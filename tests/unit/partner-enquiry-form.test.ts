import { describe, expect, it } from "vitest";
import { enquiryItems } from "@/domain/partner-sales/enquiry-form";

function form(entries: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("partner enquiry item parsing", () => {
  it("uses the client's chosen quantities and skips items set to zero", () => {
    expect(enquiryItems(form({ "qty-a": "3", "qty-b": "0", "qty-c": "1" }))).toEqual([
      { itemId: "a", quantity: 3 },
      { itemId: "c", quantity: 1 },
    ]);
  });

  it("requires at least one item", () => {
    expect(() => enquiryItems(form({ "qty-a": "0", "qty-b": "0" }))).toThrow("at least one item");
  });

  it("rejects fractional, negative or excessive quantities", () => {
    expect(() => enquiryItems(form({ "qty-a": "1.5" }))).toThrow("whole numbers");
    expect(() => enquiryItems(form({ "qty-a": "-2" }))).toThrow("whole numbers");
    expect(() => enquiryItems(form({ "qty-a": "10001" }))).toThrow("whole numbers");
  });

  it("still accepts the legacy JSON items field", () => {
    expect(enquiryItems(form({ items: JSON.stringify([{ itemId: "a", quantity: 2 }]) }))).toEqual([{ itemId: "a", quantity: 2 }]);
  });
});
