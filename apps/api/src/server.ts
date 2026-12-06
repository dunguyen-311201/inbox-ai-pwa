import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { depsFromEnv } from "./config";

const deps = depsFromEnv();
const app = createApp(deps);
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(
  `API on http://localhost:${port}/api (AI ${deps.aiEnabled ? `on: ${deps.model}` : "off: rules/templates"}, data: ${deps.inbox})`,
);

// Long-running server (Docker / Railway): run the job scheduler in-process (ADR-0016).
// Several replicas are safe: the Postgres queue claims jobs with SKIP LOCKED.
const pollSeconds = Number(process.env.JOB_POLL_SECONDS ?? 60);
if (pollSeconds > 0) {
  const secret = deps.cronSecret ?? deps.adminToken;
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const res = await app.request("/api/cron/tick", {
        method: "POST",
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
      });
      const body = (await res.json()) as { jobs?: { done: number; retried: number; dead: number } };
      const j = body.jobs;
      if (j && j.done + j.retried + j.dead > 0) console.log("jobs:", JSON.stringify(j));
    } catch (err) {
      console.warn("job tick failed:", (err as Error)?.message);
    } finally {
      running = false;
    }
  }, pollSeconds * 1000);
  console.log(`Job scheduler: every ${pollSeconds}s`);
}
