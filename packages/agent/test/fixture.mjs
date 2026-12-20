import { once } from "node:events";
import { createServer } from "node:http";

// Navigate to a real document so evaluateOnNewDocument runs before the fixture's scripts.
// Managed browsers can disallow top-level data: navigation.
export async function loadFixture(page, html, headers = {}) {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...headers });
    response.end(html);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
  } finally {
    // Chromium can leave a speculative connection open without sending HTTP.
    // No fixture request needs to survive the completed page load.
    const closed = server[Symbol.asyncDispose]();
    server.closeAllConnections();
    await closed;
  }
}
