import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
const dir = "scripts/out/pages";
await mkdir(dir, { recursive: true });
for (const name of ["index.html", "style.css", "peer.js"])
  await copyFile("pages/" + name, dir + "/" + name);
const postcard = await readFile("packages/gateway/demo/postcard.html", "utf8");
await writeFile(dir + "/postcard.html", postcard);
// Compile the fixed shared template up to the boundary before the host logic.
// The client also renders it inside an iframe without allow-scripts.
const parts = postcard.split("<!-- Host logic -->");
if (parts.length !== 2 || /<script/i.test(parts[0]))
  throw new Error("Expected a scriptless template");
await writeFile(dir + "/mirror.html", parts[0] + "</body></html>\n");
