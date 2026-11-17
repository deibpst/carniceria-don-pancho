import { describe, expect, it } from "vitest";
import { decimalString, phone } from "@don-pancho/contract";

describe("contract primitives", () => {
  it("phone acepta exactamente 10 dígitos", () => {
    expect(phone.safeParse("5512345678").success).toBe(true);
    expect(phone.safeParse("551234567").success).toBe(false);
    expect(phone.safeParse("+525512345678").success).toBe(false);
  });
  it("decimalString rechaza notación flotante", () => {
    expect(decimalString.safeParse("12.500").success).toBe(true);
    expect(decimalString.safeParse("1e3").success).toBe(false);
  });
});
