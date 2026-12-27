import type { FastifyInstance } from "fastify";

export const SECURITY_HEADERS = {
  "content-security-policy": [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss:",
    "frame-src 'self' blob:",
  ].join("; "),
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
} as const;

export function registerSecurityHeaders(app: FastifyInstance): void {
  app.addHook("onSend", async (request, reply, payload) => {
    // Browsers merge 304 headers into the cached 200. Fastify omits Content-Type
    // on revalidation, so keep the same policy only for the viewer entry points.
    const revalidated = reply.statusCode === 304;
    const contentType = reply.getHeader("content-type");
    if (
      /^\/(?:index\.html)?(?:\?|$)/.test(request.url) &&
      (request.method === "GET" || request.method === "HEAD") &&
      (reply.statusCode === 200 || revalidated) &&
      ((revalidated && contentType === undefined) ||
        (typeof contentType === "string" && /^text\/html(?:\s*;|$)/i.test(contentType))) &&
      !reply.hasHeader("permissions-policy")
    ) {
      reply.header(
        "permissions-policy",
        SECURITY_HEADERS["permissions-policy"].replace("microphone=()", "microphone=(self)"),
      );
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      if (reply.getHeader(name) === undefined) reply.header(name, value);
    }
    return payload;
  });
}
