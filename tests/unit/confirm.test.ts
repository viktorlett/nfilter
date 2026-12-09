import { describe, expect, it } from "vitest";
import { confirmNameMatches } from "@/lib/confirm";

describe("confirmNameMatches", () => {
  it("accepts the name, ignoring spaces around it and letter case", () => {
    expect(confirmNameMatches("VIP in Hanoi", "VIP in Hanoi")).toBe(true);
    expect(confirmNameMatches("  vip in hanoi ", "VIP in Hanoi")).toBe(true);
  });

  it("refuses anything else, including nothing", () => {
    expect(confirmNameMatches("VIP", "VIP in Hanoi")).toBe(false);
    expect(confirmNameMatches("VIP  in Hanoi", "VIP in Hanoi")).toBe(false);
    expect(confirmNameMatches("", "")).toBe(false);
    expect(confirmNameMatches("   ", "x")).toBe(false);
  });
});
