import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Vercel routes for the legal pages", () => {
  it("serve /privacy and /data-deletion without the .html suffix", () => {
    const script = readFileSync(resolve(__dirname, "../../../scripts/build-vercel.mjs"), "utf8");
    expect(script).toContain('{ src: "/privacy/?", dest: "/privacy.html" }');
    expect(script).toContain('{ src: "/data-deletion/?", dest: "/data-deletion.html" }');
  });
});
