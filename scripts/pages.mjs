import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
const dir = "scripts/out/pages";
await mkdir(dir, { recursive: true });
for (const name of ["index.html", "style.css", "peer.js"])
  await copyFile("pages/" + name, dir + "/" + name);
const postcard = await readFile("packages/gateway/demo/postcard.html", "utf8");
await writeFile(dir + "/postcard.html", postcard);
const mirror = postcard.replace(/<script>[\s\S]*?<\/script>/, "");
if (mirror === postcard || /<script/i.test(mirror)) throw new Error("Expected a scriptless mirror");
await writeFile(dir + "/mirror.html", mirror);
