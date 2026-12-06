// Produces Vercel Build Output API v3 (.vercel/output) so one Vercel project serves
// both the static PWA and the /api function, with workspace TS bundled by esbuild.
// https://vercel.com/docs/build-output-api/v3
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const out = ".vercel/output";
rmSync(out, { recursive: true, force: true });

execSync("npm run build -w @inbox/web", { stdio: "inherit" });
mkdirSync(`${out}/static`, { recursive: true });
cpSync("apps/web/dist", `${out}/static`, { recursive: true });

const fn = `${out}/functions/api.func`;
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ["apps/api/src/vercel.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: `${fn}/index.mjs`,
  // node-postgres optionally loads the native binding; we use the pure JS driver.
  external: ["pg-native"],
  banner: {
    js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
  },
});
writeFileSync(
  `${fn}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      maxDuration: 60,
    },
    null,
    2,
  ),
);

writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      // Vercel Cron (Hobby: once a day). 01:00 UTC = 08:00 in Vietnam: yesterday's report,
      // plus any due follow-ups. More frequent ticks: see docs/05-deployment.md (ADR-0016).
      crons: [{ path: "/api/cron/tick", schedule: "0 1 * * *" }],
      routes: [
        { src: "/sw.js", headers: { "cache-control": "no-cache" }, continue: true },
        {
          src: "/assets/(.*)",
          headers: { "cache-control": "public, max-age=31536000, immutable" },
          continue: true,
        },
        { src: "/api(?:/.*)?", dest: "/api" },
        { handle: "filesystem" },
        { src: "/(.*)", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log("Vercel output ready in", out);
