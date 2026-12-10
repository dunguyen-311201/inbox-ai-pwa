import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Vercel routes for the legal pages", () => {
  it("serve /privacy and /data-deletion without the .html suffix", () => {
    const script = readFileSync(
      new URL("../../../scripts/build-vercel.mjs", import.meta.url),
      "utf8",
    );
    expect(script).toContain('{ src: "/privacy/?", dest: "/privacy.html" }');
    expect(script).toContain('{ src: "/data-deletion/?", dest: "/data-deletion.html" }');
  });
});
