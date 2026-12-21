import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";

const COOKIE = "__Host-mirror-google";
const callback = "/gate/google/callback";
const ttl = 300;
const random = () => randomBytes(32).toString("base64url");
type Attempt = { binding: string; verifier: string; expires: number; approve: boolean };

export function googleLogin(
  env: NodeJS.ProcessEnv,
  now: () => number,
  request: typeof fetch = fetch,
) {
  const id = env.MIRROR_GOOGLE_CLIENT_ID?.trim();
  const secret = env.MIRROR_GOOGLE_CLIENT_SECRET?.trim();
  const emails = env.MIRROR_GOOGLE_ALLOWED_EMAILS?.trim();
  if (!id && !secret && !emails) return;
  const allowed = new Set(
    emails
      ?.toLowerCase()
      .split(",")
      .map((e) => e.trim()),
  );
  if (
    !id ||
    !secret ||
    !emails ||
    [...allowed].some((e) => !/^[^@\s]+@[^@\s]+$/.test(e) || e.includes("*"))
  )
    throw Error("Google login requires a client ID, secret and exact allowed email addresses");
  const origin = env.MIRROR_PUBLIC_ORIGIN;
  if (!origin?.startsWith("https://") || new URL(origin).origin !== origin)
    throw Error("Google login requires MIRROR_PUBLIC_ORIGIN as a bare HTTPS origin");
  const redirect = origin + callback;
  const attempts = new Map<string, Attempt>();
  const cookie = (binding: string) =>
    `${COOKIE}=${binding}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${binding ? ttl : 0}`;

  return (
    app: FastifyInstance,
    read: (cookies: string | undefined, name: string) => string | undefined,
    grant: (reply: FastifyReply) => void,
  ) => {
    app.get("/gate/google", async (req, reply) => {
      reply.header("cache-control", "no-store");
      if (req.headers.host !== new URL(origin).host)
        return reply.code(400).send("Use the configured HTTPS address.");
      for (const [state, item] of attempts) if (item.expires <= now()) attempts.delete(state);
      if (attempts.size >= 256) return reply.code(429).send("Please try again later.");
      const state = random(),
        binding = random(),
        verifier = random();
      attempts.set(state, {
        binding,
        verifier,
        expires: now() + ttl * 1000,
        approve: req.url === "/gate/google?approve=1",
      });
      const params = new URLSearchParams({
        response_type: "code",
        client_id: id,
        redirect_uri: redirect,
        scope: "openid email",
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        prompt: "select_account",
      });
      return reply
        .header("set-cookie", cookie(binding))
        .redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params);
    });
    app.get<{ Querystring: { state?: string; code?: string } }>(callback, async (req, reply) => {
      reply.header("cache-control", "no-store");
      const { state, code } = req.query;
      const attempt = typeof state === "string" ? attempts.get(state) : undefined;
      const deny = () =>
        reply
          .code(403)
          .type("text/html")
          .send(
            '<p>Google sign-in failed or the account is not allowed.</p><a href="/gate">Return to sign in</a>',
          );
      if (
        !state ||
        !attempt ||
        req.headers.host !== new URL(origin).host ||
        read(req.headers.cookie, COOKIE) !== attempt.binding
      )
        return deny();
      attempts.delete(state);
      reply.header("set-cookie", cookie(""));
      if (attempt.expires <= now() || typeof code !== "string" || !code) return deny();
      try {
        const token = await request("https://oauth2.googleapis.com/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: id,
            client_secret: secret,
            code,
            redirect_uri: redirect,
            code_verifier: attempt.verifier,
          }),
        });
        if (!token.ok) return deny();
        const { access_token } = (await token.json()) as { access_token?: string };
        if (typeof access_token !== "string" || !access_token) return deny();
        // Read the identity directly from Google's TLS-protected UserInfo endpoint.
        // Never trust claims decoded from an unsigned or unverified token.
        const response = await request("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { authorization: "Bearer " + access_token },
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return deny();
        const info = (await response.json()) as Record<string, unknown>;
        if (
          typeof info.sub !== "string" ||
          !info.sub ||
          info.email_verified !== true ||
          typeof info.email !== "string" ||
          !allowed.has(info.email.toLowerCase())
        )
          return deny();
      } catch {
        return deny();
      }
      grant(reply);
      // Use a fresh same-site navigation so Strict cookies reach the app.
      const path = attempt.approve ? "/gate/approve" : "/";
      return reply
        .type("text/html")
        .send(
          `<meta name="referrer" content="no-referrer"><a href="${path}">Continue</a><script>location.replace("${path}")</script>`,
        );
    });
  };
}
