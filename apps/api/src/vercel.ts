import { getRequestListener } from "@hono/node-server";
import { createApp } from "./app";
import { depsFromEnv } from "./config";

/** Vercel Node.js function entry (bundled by scripts/build-vercel.mjs). */
export default getRequestListener(createApp(depsFromEnv()).fetch);
