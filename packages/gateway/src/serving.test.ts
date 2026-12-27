import Fastify from "fastify";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ACCESS_COOKIE, createAccessGate } from "./auth/access-gate";
import { registerSecurityHeaders, SECURITY_HEADERS } from "./security-headers";
import { gatewayHost, registerViewerStatic } from "./serving";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe("gateway production serving", () => {
  it("serves the viewer index at root behind the access gate when dist exists", async () => {
    const root = await mkdtemp(join(tmpdir(), "mirror-viewer-dist-test-"));
    roots.push(root);
    await writeFile(join(root, "index.html"), "<!doctype html><title>Mirror viewer</title>");
    await writeFile(join(root, "other.html"), "<!doctype html><title>Other page</title>");

    const app = Fastify();
    registerSecurityHeaders(app);
    const gate = createAccessGate({
      password: "correct",
      secret: Buffer.from("serving-test-secret"),
    });
    app.addHook("preHandler", gate.preHandler);
    gate.registerRoutes(app);
    expect(await registerViewerStatic(app, root)).toBe(true);
    app.get("/healthz", async () => ({ ok: true }));

    const blocked = await app.inject({ url: "/" });
    expect(blocked.statusCode).toBe(302);
    expect(blocked.headers.location).toBe("/gate");
    expect(blocked.headers["permissions-policy"]).toBe(SECURITY_HEADERS["permissions-policy"]);

    const granted = await app.inject({
      method: "POST",
      url: "/gate",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "password=correct",
    });
    const setCookie = granted.headers["set-cookie"];
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(";", 1)[0];
    expect(cookie).toContain(`${ACCESS_COOKIE}=`);

    for (const url of ["/", "/index.html?reload=1", "/other.html"]) {
      const response = await app.inject({ url, headers: { cookie } });
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("text/html");
      if (url === "/other.html") {
        expect(response.headers["permissions-policy"]).toBe(SECURITY_HEADERS["permissions-policy"]);
      } else {
        expect(response.body).toContain("<title>Mirror viewer</title>");
        expect(response.headers["permissions-policy"]).toContain("microphone=(self)");
      }

      const revalidated = await app.inject({
        url,
        headers: { cookie, "if-none-match": response.headers.etag },
      });
      expect(revalidated.statusCode).toBe(304);
      expect(revalidated.headers["permissions-policy"]).toBe(
        response.headers["permissions-policy"],
      );
    }
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);
    await app.close();
  });

  it("starts normally without registering static routes when dist is absent", async () => {
    const parent = await mkdtemp(join(tmpdir(), "mirror-missing-viewer-test-"));
    roots.push(parent);
    const app = Fastify();

    expect(await registerViewerStatic(app, join(parent, "dist"))).toBe(false);
    await app.ready();
    expect((await app.inject({ url: "/" })).statusCode).toBe(404);
    await app.close();
  });

  it("only binds the unauthenticated test harness to literal loopback addresses", () => {
    const env = { MIRROR_E2E: "1" };
    expect(gatewayHost(env)).toBe("127.0.0.1");
    expect(gatewayHost({ ...env, GATEWAY_HOST: "::1" })).toBe("::1");
    for (const host of ["0.0.0.0", "::", "gateway.example", ""]) {
      expect(() => gatewayHost({ ...env, GATEWAY_HOST: host })).toThrow(/loopback|127.0.0.1/);
    }
  });

  it("uses GATEWAY_HOST when configured and keeps the loopback default", () => {
    expect(gatewayHost({})).toBe("127.0.0.1");
    expect(gatewayHost({ GATEWAY_HOST: "172.19.0.1" })).toBe("172.19.0.1");
  });
});
