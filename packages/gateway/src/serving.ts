import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const VIEWER_DIST_ROOT =
  process.env.VIEWER_DIST_ROOT ?? fileURLToPath(new URL("../../viewer/dist", import.meta.url));

export function gatewayHost(env: NodeJS.ProcessEnv = process.env): string {
  const host = env.GATEWAY_HOST ?? "127.0.0.1";
  if (env.MIRROR_E2E === "1" && host !== "127.0.0.1" && host !== "::1") {
    throw new Error("MIRROR_E2E requires GATEWAY_HOST=127.0.0.1 or ::1");
  }
  return host;
}

export async function registerViewerStatic(
  app: FastifyInstance,
  root = VIEWER_DIST_ROOT,
): Promise<boolean> {
  if (!existsSync(root)) return false;
  await app.register(fastifyStatic, { root });
  return true;
}
