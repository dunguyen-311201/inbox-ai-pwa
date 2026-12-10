import { AURA_CLINIC_CONTEXT } from "@inbox/adapters";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, LEGACY_BUSINESS_CONTEXTS, withDefaults } from "../src/services/settings";

describe("settings defaults", () => {
  it("defaults the business context to Aura Clinic", () => {
    expect(DEFAULT_SETTINGS.businessContext).toBe(AURA_CLINIC_CONTEXT);
    expect(AURA_CLINIC_CONTEXT).toMatch(/Aura Clinic/);
  });

  it("replaces the old fashion-shop sample saved on this device, but keeps the owner's own text", () => {
    const legacy = LEGACY_BUSINESS_CONTEXTS[0] ?? "";
    expect(withDefaults({ businessContext: legacy }).businessContext).toBe(AURA_CLINIC_CONTEXT);
    const placeholderAura = LEGACY_BUSINESS_CONTEXTS[1] ?? "";
    expect(placeholderAura).toMatch(/\[ĐỊA CHỈ\]/);
    expect(withDefaults({ businessContext: placeholderAura }).businessContext).toBe(
      AURA_CLINIC_CONTEXT,
    );
    expect(withDefaults({ businessContext: "Spa của tôi" }).businessContext).toBe("Spa của tôi");
  });
});
