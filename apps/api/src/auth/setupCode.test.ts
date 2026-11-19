import { describe, expect, it } from "vitest";
import { checkSetupCode } from "./setupCode.js";

describe("checkSetupCode", () => {
  it("acepta el código exacto", () => {
    expect(checkSetupCode("abc123", "abc123")).toBe(true);
  });

  it("rechaza código distinto, también de otro largo (no lanza)", () => {
    expect(checkSetupCode("abc124", "abc123")).toBe(false);
    expect(checkSetupCode("a", "abc123")).toBe(false);
    expect(checkSetupCode("abc123456789", "abc123")).toBe(false);
  });

  it("SETUP_CODE sin configurar (undefined o vacío) → siempre false", () => {
    expect(checkSetupCode("", "")).toBe(false);
    expect(checkSetupCode("x", "")).toBe(false);
    expect(checkSetupCode("x", undefined)).toBe(false);
  });
});
