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

  it("keeps non-HTML, errors and stricter policies denied on the viewer path", async () => {
    const app = Fastify();
    registerSecurityHeaders(app);
    app.get("/", async (request, reply) => {
      if (request.url === "/?error") return reply.code(403).type("text/html").send("blocked");
      if (request.url === "/?override") {
        return reply.code(304).header("permissions-policy", "microphone=()").send();
      }
      return reply.code(304).type("application/json").send();
    });
    for (const url of ["/", "/?error"]) {
      expect((await app.inject({ url })).headers["permissions-policy"]).toBe(
        SECURITY_HEADERS["permissions-policy"],
      );
    }
    expect((await app.inject({ url: "/?override" })).headers["permissions-policy"]).toBe(
      "microphone=()",
    );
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
