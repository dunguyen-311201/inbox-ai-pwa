import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { siteVerificationMeta } from "./src/site-verification.ts";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "zalo-site-verification",
      transformIndexHtml: (html) =>
        html.replace("</head>", `${siteVerificationMeta(process.env)}</head>`),
    },
  ],
  server: {
    proxy: { "/api": "http://localhost:8787" },
  },
  build: { outDir: "dist", sourcemap: true },
  test: {
    name: "web",
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
