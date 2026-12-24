import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/integrations/email/outbox", () => ({ enqueueEmail: vi.fn() }));
import { DEFAULT_COMMERCE } from "@/domain/commerce/config";
import { innozanziPrice } from "@/domain/commerce/engine";
import { priceRawPackage } from "@/domain/partner-packages/pricing";
import { matchesKind, pickCandidate, STARTER_TEMPLATES } from "@/domain/partner-packages/starter";
import { initialsFrom, validSignatureImage } from "@/domain/partnerships/agreement-service";
import { standardAgreementBody } from "@/domain/partnerships/agreement-template";

const laptop = { productId: "p-1", name: "Business laptop", sku: "LAP", quantity: 2, cost: "8000", retailGross: "12000" };
const printer = { productId: "p-2", name: "Office printer", sku: "PRN", quantity: 1, cost: "2000", retailGross: "3200" };

describe("package pricing", () => {
  it("charges the partner our protected minimum price per item and never less", () => {
    const result = priceRawPackage({ lines: [laptop, printer], extraMarginPercent: 0, partnerMarginPercent: 10, settings: DEFAULT_COMMERCE });
    if (!result.ok) throw new Error(result.reason);
    const laptopFloor = innozanziPrice(8000, DEFAULT_COMMERCE).floor.gross;
    expect(result.lines[0].partnerUnit.eq(laptopFloor)).toBe(true);
    expect(result.partnerTotal.eq(result.lines[0].partnerUnit.mul(2).plus(result.lines[1].partnerUnit))).toBe(true);
    expect(result.innozanziProfit.gt(0)).toBe(true);
  });

  it("adds the partner's profit on top to make the fixed selling price", () => {
    const result = priceRawPackage({ lines: [laptop, printer], extraMarginPercent: 0, partnerMarginPercent: 10, settings: DEFAULT_COMMERCE });
    if (!result.ok) throw new Error(result.reason);
    expect(result.sellingPrice.gte(result.partnerTotal.mul(1.1).toDecimalPlaces(2))).toBe(true);
    expect(result.partnerProfit.eq(result.sellingPrice.minus(result.partnerTotal))).toBe(true);
    expect(result.partnerProfitPercent.toNumber()).toBeCloseTo(10, 0);
  });

  it("warns staff when the selling price is above our own shop price instead of squeezing the partner", () => {
    const result = priceRawPackage({ lines: [laptop, printer], extraMarginPercent: 0, partnerMarginPercent: 20, settings: DEFAULT_COMMERCE });
    if (!result.ok) throw new Error(result.reason);
    expect(result.retailTotal.eq(new Decimal(27200))).toBe(true);
    expect(result.aboveRetail).toBe(true);
    expect(result.partnerProfitPercent.toNumber()).toBeCloseTo(20, 0);
  });

  it("applies an extra Innozanzi margin and a fixed selling price when set", () => {
    const base = priceRawPackage({ lines: [laptop], extraMarginPercent: 0, partnerMarginPercent: 10, settings: DEFAULT_COMMERCE });
    const extra = priceRawPackage({ lines: [laptop], extraMarginPercent: 5, partnerMarginPercent: 10, sellingPriceOverride: 30000, settings: DEFAULT_COMMERCE });
    if (!base.ok || !extra.ok) throw new Error("expected prices");
    expect(extra.partnerTotal.gt(base.partnerTotal)).toBe(true);
    expect(extra.innozanziProfit.gt(base.innozanziProfit)).toBe(true);
    expect(extra.sellingPrice.toNumber()).toBe(30000);
  });

  it("explains why a package cannot be priced", () => {
    expect(priceRawPackage({ lines: [], extraMarginPercent: 0, partnerMarginPercent: 10, settings: DEFAULT_COMMERCE })).toMatchObject({ ok: false });
    expect(priceRawPackage({ lines: [{ ...laptop, cost: null }], extraMarginPercent: 0, partnerMarginPercent: 10, settings: DEFAULT_COMMERCE })).toMatchObject({ ok: false, reason: expect.stringContaining("no cost price") });
    expect(priceRawPackage({ lines: [laptop], extraMarginPercent: 0, partnerMarginPercent: 10, sellingPriceOverride: 100, settings: DEFAULT_COMMERCE })).toMatchObject({ ok: false, reason: expect.stringContaining("below") });
  });
});

describe("starter packages", () => {
  it("has two packages for each business size", () => {
    for (const tier of ["SMALL", "MEDIUM", "BIG"]) expect(STARTER_TEMPLATES.filter((template) => template.tier === tier)).toHaveLength(2);
  });

  it("matches products by whole word and skips accessories", () => {
    expect(matchesKind("HP 250 G9 Laptop 15.6\"", ["laptop", "notebook"])).toBe(true);
    expect(matchesKind("Laptop Bag 15\"", ["laptop", "notebook"])).toBe(false);
    expect(matchesKind("Mecer 650VA UPS", ["ups"])).toBe(true);
    expect(matchesKind("Cable groups organiser", ["ups"])).toBe(false);
    expect(matchesKind("HP 305 Ink Cartridge for printer", ["printer"])).toBe(false);
  });

  it("picks cheaper products for small businesses and better ones for big", () => {
    const options = [10, 20, 30, 40, 50].map((price) => ({ id: String(price), name: `item ${price}`, price }));
    expect(pickCandidate(options, "low")?.price).toBe(20);
    expect(pickCandidate(options, "mid")?.price).toBe(30);
    expect(pickCandidate(options, "high")?.price).toBe(50);
    expect(pickCandidate([], "mid")).toBeNull();
  });
});

describe("partner agreement", () => {
  it("binds partners to the agreed selling price and protects our name", () => {
    const body = standardAgreementBody("Moale Supplies", "Business Procurement Partner");
    expect(body).toContain("Moale Supplies");
    expect(body).toMatch(/must sell every package at exactly that agreed selling price/);
    expect(body).toMatch(/OUR NAME AND REPUTATION/);
    expect(body).toMatch(/Electronic Communications and Transactions Act 25 of 2002/);
    expect(body).toMatch(/suspend your Partner workspace immediately/);
  });

  it("accepts only a real PNG drawing as a signature", () => {
    const png = `data:image/png;base64,iVBORw0KGgo${"A".repeat(400)}`;
    expect(validSignatureImage(png)).toBe(true);
    expect(validSignatureImage("")).toBe(false);
    expect(validSignatureImage("data:image/png;base64,iVBORw0KGgo")).toBe(false);
    expect(validSignatureImage(`data:image/svg+xml;base64,${"A".repeat(400)}`)).toBe(false);
    expect(validSignatureImage(`data:image/png;base64,iVBORw0KGgo${"A".repeat(400_000)}`)).toBe(false);
    expect(validSignatureImage(`data:image/png;base64,iVBORw0KGgo<script>${"A".repeat(400)}`)).toBe(false);
  });

  it("derives initials from the signer's name", () => {
    expect(initialsFrom("Mpumelelo  Moale")).toBe("MM");
    expect(initialsFrom("")).toBe("X");
  });
});
