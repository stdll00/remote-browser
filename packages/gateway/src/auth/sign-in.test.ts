import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { ACCESS_COOKIE, createAccessGate } from "./access-gate";

const origin = "https://display.example";
const headers = { origin, host: "display.example" };
const config = {
  MIRROR_GOOGLE_CLIENT_ID: "client",
  MIRROR_GOOGLE_CLIENT_SECRET: "test-secret",
  MIRROR_GOOGLE_ALLOWED_EMAILS: "owner@example.com,second@example.com",
  MIRROR_PUBLIC_ORIGIN: origin,
};
const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((close) => close()));
});

function harness(env: NodeJS.ProcessEnv = {}, googleFetch?: typeof fetch) {
  const app = Fastify();
  let time = 1_800_000_000_000;
  const gate = createAccessGate({
    password: "local",
    env,
    googleFetch,
    now: () => time,
    canApprove: (req) => req.headers.cookie?.includes("session=driver") === true,
    cookiesOnSuccess: () => ["session=driver; Path=/; Secure; HttpOnly"],
  });
  app.addHook("preHandler", gate.preHandler);
  gate.registerRoutes(app);
  cleanups.push(() => app.close());
  const post = (url: string, cookie = "", payload = {}, source = origin) =>
    app.inject({ method: "POST", url, headers: { ...headers, cookie, origin: source }, payload });
  return { app, post, advance: () => (time += 301000) };
}
function cookieOf(res: { cookies: Array<{ name: string; value: string }> }) {
  return res.cookies.map((c) => c.name + "=" + c.value).join("; ");
}

it("allows only a signed-in owner to grant a pending device, with one cookie-bound redemption", async () => {
  const { app, post, advance } = harness();
  const approve = "/gate/approve",
    newRequest = "/gate/device",
    poll = newRequest + "/poll";
  expect((await app.inject(approve)).headers.location).toBe("/gate?approve=1");
  expect((await post(newRequest, "", {}, "https://other.example")).statusCode).toBe(403);
  const start = await post(newRequest);
  const code = start.body.match(/<output>(\d{4} \d{4})<\/output>/)?.[1];
  expect(code).toBeDefined();
  const device = cookieOf(start);
  expect(device).not.toContain(ACCESS_COOKIE);
  expect((await post(poll, device)).statusCode).toBe(202);
  expect((await post(approve, device, { code })).statusCode).toBe(401);
  const owner = cookieOf(await post("/gate", "", { password: "local" }));
  expect(
    (await post(approve, owner.replace("session=driver", "session=viewer"), { code })).statusCode,
  ).toBe(403);
  expect((await post(approve, owner, { code }, "https://other.example")).statusCode).toBe(403);
  expect((await post(approve, owner, { code })).statusCode).toBe(200);
  expect((await post(approve, owner, { code })).statusCode).toBe(400);
  expect((await post(poll, "", { code })).statusCode).toBe(410);
  const response = await post(poll, device);
  expect(response.statusCode).toBe(204);
  expect(cookieOf(response)).toContain(ACCESS_COOKIE);
  expect(cookieOf(response)).toContain("session=driver");
  expect((await post(poll, device)).statusCode).toBe(410);
  const next = await post(newRequest);
  advance();
  expect((await post(poll, cookieOf(next))).statusCode).toBe(410);
});
it("limits both approval routes before authorization without consuming the polling budget", async () => {
  const { app, post } = harness();
  const owner = cookieOf(await post("/gate", "", { password: "local" }));
  const get = () => app.inject({ url: "/gate/approve", headers: { ...headers, cookie: owner } });
  const approve = () => post("/gate/approve", owner, { code: "bad" });
  const start = () => post("/gate/device");
  let device = "";
  for (let i = 0; i < 12; i++) {
    expect((await get()).statusCode).toBe(200);
    expect((await approve()).statusCode).toBe(400);
    const pairing = await start();
    expect(pairing.statusCode).toBe(200);
    device = cookieOf(pairing);
  }
  for (const request of [get, approve, start]) expect((await request()).statusCode).toBe(429);
  for (let i = 0; i < 32; i++)
    expect((await post("/gate/device/poll", device)).statusCode).toBe(202);
});
it("requires explicit HTTPS and an exact Google allowlist", async () => {
  for (const env of [
    { ...config, MIRROR_PUBLIC_ORIGIN: "http://example.com" },
    { ...config, MIRROR_GOOGLE_ALLOWED_EMAILS: "*" },
    { ...config, MIRROR_GOOGLE_CLIENT_SECRET: "" },
  ])
    expect(() => createAccessGate({ password: "owner", env })).toThrow(/Google login/);
  expect((await harness().app.inject("/gate")).body).not.toContain("/gate/google");
});
it("binds Google state to the initiating browser and the code to PKCE, then issues both cookies once", async () => {
  let verifier = "";
  const google = vi.fn<typeof fetch>(async (input, init) => {
    expect(init?.redirect).toBe("error");
    if (String(input) === "https://oauth2.googleapis.com/token") {
      const body = init?.body as URLSearchParams;
      verifier = body.get("code_verifier")!;
      expect(body.get("redirect_uri")).toBe(origin + "/gate/google/callback");
      expect(body.get("client_secret")).toBe(config.MIRROR_GOOGLE_CLIENT_SECRET);
      return Response.json({ access_token: "server-only" });
    }
    expect(String(input)).toBe("https://openidconnect.googleapis.com/v1/userinfo");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer server-only");
    return Response.json({ email: "Owner@example.com", sub: "abc", email_verified: true });
  });
  const { app } = harness(config, google);
  const start = await app.inject({ url: "/gate/google?approve=1", headers });
  const redirect = new URL(start.headers.location!);
  expect(redirect.origin).toBe("https://accounts.google.com");
  expect(redirect.searchParams.get("code_challenge_method")).toBe("S256");
  expect(redirect.href).not.toContain("test-secret");
  const url = "/gate/google/callback?code=code&state=" + redirect.searchParams.get("state");
  const callback = (cookie: string) => app.inject({ url, headers: { ...headers, cookie } });
  expect((await callback("")).statusCode).toBe(403);
  expect(google).not.toHaveBeenCalled();
  const result = await callback(cookieOf(start));
  expect(result.statusCode).toBe(200);
  expect(result.body).toContain("/gate/approve");
  expect(cookieOf(result)).toContain(ACCESS_COOKIE);
  expect(cookieOf(result)).toContain("session=driver");
  expect(redirect.searchParams.get("code_challenge")).toBe(
    createHash("sha256").update(verifier).digest("base64url"),
  );
  expect((await callback(cookieOf(start))).statusCode).toBe(403);
  expect(google).toHaveBeenCalledTimes(2);
});
it("rejects expired, unverified and unlisted Google attempts", async () => {
  for (const user of [
    null,
    { email: "owner@example.com", email_verified: false },
    { email: "unknown@example.com", email_verified: true },
  ]) {
    const google = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: "access" }))
      .mockResolvedValueOnce(Response.json({ sub: "abc", ...user }));
    const { app, advance } = harness(config, google);
    const start = await app.inject({ url: "/gate/google", headers });
    const state = new URL(start.headers.location!).searchParams.get("state");
    if (!user) advance();
    const res = await app.inject({
      url: "/gate/google/callback?code=code&state=" + state,
      headers: { ...headers, cookie: cookieOf(start) },
    });
    expect(res.statusCode).toBe(403);
    expect(cookieOf(res)).not.toContain(ACCESS_COOKIE);
    expect(google).toHaveBeenCalledTimes(user ? 2 : 0);
  }
});
