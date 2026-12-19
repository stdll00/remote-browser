import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { registerSecurityHeaders, SECURITY_HEADERS } from "./security-headers";

describe("security headers", () => {
  it("applies the browser-facing baseline to every response", async () => {
    const app = Fastify();
    registerSecurityHeaders(app);
    app.get("/", async () => ({ ok: true }));

    const response = await app.inject({ method: "GET", url: "/" });

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers[name]).toBe(value);
    }
    await app.close();
  });

  it("only allows self microphone capture for the viewer HTML", async () => {
    const app = Fastify();
    registerSecurityHeaders(app);
    app.get("/*", async (_, reply) => reply.type("text/html").send("shell"));
    for (const url of ["/", "/index.html?test"]) {
      const response = await app.inject({ url });
      expect(response.headers["permissions-policy"]).toContain("microphone=(self)");
      expect(response.headers["permissions-policy"]).toContain("camera=()");
    }
    for (const url of ["/gate", "/s/asset", "/file.html"]) {
      expect((await app.inject({ url })).headers["permissions-policy"]).toContain("microphone=()");
    }
    await app.close();
  });

  it("does not replace a stricter route-specific value", async () => {
    const app = Fastify();
    registerSecurityHeaders(app);
    app.get("/", async (_request, reply) => {
      reply.header("referrer-policy", "same-origin");
      return { ok: true };
    });

    const response = await app.inject({ method: "GET", url: "/" });

    expect(response.headers["referrer-policy"]).toBe("same-origin");
    await app.close();
  });
});
