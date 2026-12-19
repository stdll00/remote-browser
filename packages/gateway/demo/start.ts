import { startDemo } from "./server";

const demo = await startDemo(Number(process.env.DEMO_PORT ?? 4173), process.env.DEMO_PREVIEW_HOST);
console.log("Remote Browser demo at " + demo.url);
process.once("SIGINT", demo.close);
process.once("SIGTERM", demo.close);
