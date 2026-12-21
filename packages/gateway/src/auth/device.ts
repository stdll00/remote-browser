import { randomBytes, randomInt } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { IncomingMessage } from "node:http";

const COOKIE = "__Host-mirror-pair";
const ttl = 300;
const cookie = (id: string) =>
  `${COOKIE}=${id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${id ? ttl : 0}`;
type Pairing = { code: string; expires: number; approved: boolean };
interface Options {
  grant(reply: FastifyReply): void;
  read(header: string | undefined, name: string): string | undefined;
  now(): number;
  authorized(request: IncomingMessage): boolean;
  page(title: string, body: string): string;
}

function sameOrigin(req: FastifyRequest) {
  const host = req.headers.host;
  const origin = req.headers.origin;
  return (
    !!host &&
    (origin === "https://" + host ||
      (/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) && origin === "http://" + host))
  );
}

export function registerDeviceApproval(
  app: FastifyInstance,
  { grant, read, now, authorized, page }: Options,
) {
  const pending = new Map<string, Pairing>();
  const attempts = new Map<string, { count: number; expires: number }>();
  function limit(req: FastifyRequest) {
    const time = now();
    for (const [key, item] of pending) if (item.expires <= time) pending.delete(key);
    for (const [key, item] of attempts) if (item.expires <= time) attempts.delete(key);
    const key = req.url.split("?")[0] + "@" + req.ip;
    const entry = attempts.get(key) ?? { count: 0, expires: time + 60000 };
    if (attempts.size >= 1024 || ++entry.count > 12) return true;
    attempts.set(key, entry);
    return false;
  }
  function render(reply: FastifyReply, status: number, title: string, html: string) {
    return (
      reply
        .code(status)
        // Preserve Origin on same-site form POSTs, including older Silk engines.
        .header("referrer-policy", "same-origin")
        .header("cache-control", "no-store")
        .type("text/html; charset=utf-8")
        .send(page(title, html))
    );
  }
  const deviceId = (req: FastifyRequest) => read(req.headers.cookie, COOKIE) ?? "";
  const start = '<form method="post" action="/gate/device"><button>Show my code</button></form>';
  app.get("/gate/device", async (_req, reply) =>
    render(
      reply,
      200,
      "Connect this device",
      `<p>Use a phone or computer to approve this browser. Keep this screen open while you sign in.</p>${start}<a href="/gate">Back to sign in</a>`,
    ),
  );
  app.post("/gate/device", async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send();
    if (limit(req) || pending.size >= 256)
      return render(reply, 429, "Too many requests", "<p>Wait a minute and try again.</p>" + start);
    pending.delete(deviceId(req));
    const id = randomBytes(32).toString("base64url");
    let code: string;
    do {
      code = String(randomInt(100000000)).padStart(8, "0");
    } while ([...pending.values()].some((p) => p.code === code));
    pending.set(id, { code, expires: now() + ttl * 1000, approved: false });
    reply.header("set-cookie", cookie(id));
    return render(
      reply,
      200,
      "Approve this device",
      `
    <p>On your phone or computer, open</p>
    <strong id="address">/gate/approve</strong>
    <p>Sign in and enter this code within 5 minutes.</p>
    <output>${code.slice(0, 4)} ${code.slice(4)}</output>
    <p id="status" role="status">Waiting for approval…</p>
    <a href="/gate/device">Start over</a>
    <script>
    document.getElementById('address').textContent=location.origin+'/gate/approve';
    var statusText=document.getElementById('status');
    function check(){
      fetch('/gate/device/poll',{method:'POST',credentials:'same-origin'}).then(function(r){
        if(r.status===204){location.replace('/');return}
        if(r.status===202){setTimeout(check,2000);return}
        statusText.textContent="Code expired or cookies blocked. Start over.";
      }).catch(function(){statusText.textContent='Reconnecting…';setTimeout(check,3500)});
    }
    setTimeout(check,2000);
    </script>`,
    );
  });
  app.post("/gate/device/poll", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (!sameOrigin(req)) return reply.code(403).send();
    const id = deviceId(req),
      pairing = pending.get(id);
    if (!pairing || pairing.expires <= now()) {
      pending.delete(id);
      return reply.code(410).send();
    }
    if (!pairing.approved) return reply.code(202).send();
    pending.delete(id);
    reply.header("set-cookie", cookie(""));
    grant(reply);
    return reply.code(204).send();
  });
  const form = `<p>Only enter a code shown on a device you control. Approval gives that browser full access for up to 60 days.</p>
    <form method="post" action="/gate/approve">
     <label>Device code<input name="code" type="text" required inputmode="numeric" placeholder="1234 5678" autocomplete="off" maxlength="9" pattern="[0-9]{4} ?[0-9]{4}"></label>
     <button>Approve full access</button>
    </form><a href="/">Cancel</a>`;
  app.get("/gate/approve", async (req, reply) => {
    if (!authorized(req.raw))
      return reply.code(403).send("Sign in as the owner to approve a device.");
    return render(reply, 200, "Approve a device", form);
  });
  app.post<{ Body: { code?: unknown } }>("/gate/approve", async (req, reply) => {
    if (!authorized(req.raw) || !sameOrigin(req)) return reply.code(403).send();
    if (limit(req)) return reply.code(429).send("Try again in one minute.");
    const raw = req.body?.code;
    const code = typeof raw === "string" ? raw.replace(" ", "") : "";
    const pair = [...pending.values()].find((p) => p.code === code && !p.approved);
    if (!pair)
      return render(
        reply,
        400,
        "Check your code",
        '<p role="alert">Invalid or expired code.</p>' + form,
      );
    pair.approved = true;
    return render(
      reply,
      200,
      "Device approved",
      '<p>Return to your device to finish connecting.</p><a href="/">Back to Remote Browser</a>',
    );
  });
}
