import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { depsFromEnv } from "./config";

const deps = depsFromEnv();
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(deps).fetch, port });
console.log(
  `API on http://localhost:${port}/api (AI ${deps.aiEnabled ? `on: ${deps.model}` : "off: rules/templates"})`,
);
