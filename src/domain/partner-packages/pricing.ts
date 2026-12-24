import Decimal from "decimal.js";
import type { CommerceSettings } from "@/domain/commerce/config";
import { innozanziPrice, roundRetailPrice } from "@/domain/commerce/engine";

export const PACKAGE_TIERS = ["SMALL", "MEDIUM", "BIG"] as const;
export type PackageTier = (typeof PACKAGE_TIERS)[number];

export const PACKAGE_TIER_LABELS: Record<PackageTier, string> = {
  SMALL: "Small business",
  MEDIUM: "Medium business",
  BIG: "Big business",
};

/** Default partner profit per tier: smaller partners sell fewer units, so earn a little more per package. */
export const DEFAULT_PARTNER_MARGIN: Record<PackageTier, number> = { SMALL: 15, MEDIUM: 12, BIG: 10 };

export type PackageLineInput = {
  productId: string;
  name: string;
  sku: string;
  quantity: number;
  cost: Decimal.Value | null;
  retailGross: Decimal.Value;
};

export type PackageLinePrice = {
  productId: string;
  name: string;
  sku: string;
  quantity: number;
  cost: Decimal;
  /** What the partner pays Innozanzi per unit (never below the protected floor). */
  partnerUnit: Decimal;
  retailUnit: Decimal;
  innozanziProfitUnit: Decimal;
};

export type PackagePrice = {
  ok: true;
  lines: PackageLinePrice[];
  costTotal: Decimal;
  /** What the partner pays Innozanzi for one package. */
  partnerTotal: Decimal;
  /** The fixed price the partner must sell one package at. */
  sellingPrice: Decimal;
  partnerProfit: Decimal;
  partnerProfitPercent: Decimal;
  /** Innozanzi's contribution after payment fees and reserve. */
  innozanziProfit: Decimal;
  /** What the same items cost on the Innozanzi shop. */
  retailTotal: Decimal;
  /** Selling price is above what the same items cost in our own shop (shown to staff as a warning). */
  aboveRetail: boolean;
};

export type PackagePriceProblem = { ok: false; reason: string };

/**
 * Price one package. Each item costs the partner Innozanzi's protected minimum
 * price (covers supplier cost, delivery, payment fees, reserve and our small
 * margin) plus an optional extra margin. The partner then sells at a fixed
 * price with their margin on top. Our minimum price is often close to our
 * shop price, so capping at the shop price would leave partners almost
 * nothing; instead staff are warned when a package sells above it.
 */
export function priceRawPackage(input: {
  lines: PackageLineInput[];
  extraMarginPercent: Decimal.Value;
  partnerMarginPercent: Decimal.Value;
  sellingPriceOverride?: Decimal.Value | null;
  settings: CommerceSettings;
}): PackagePrice | PackagePriceProblem {
  if (!input.lines.length) return { ok: false, reason: "Add at least one product." };
  const extra = new Decimal(input.extraMarginPercent).div(100).plus(1);
  const lines: PackageLinePrice[] = [];
  for (const line of input.lines) {
    if (line.cost === null || new Decimal(line.cost).lte(0)) return { ok: false, reason: `${line.name} has no cost price. Add one in Products first.` };
    const cost = new Decimal(line.cost);
    const floor = innozanziPrice(cost, input.settings).floor;
    const partnerUnit = floor.gross.mul(extra).toDecimalPlaces(2, Decimal.ROUND_CEIL);
    const extraNet = partnerUnit.minus(floor.gross).div(floor.gross.div(floor.net));
    lines.push({
      productId: line.productId,
      name: line.name,
      sku: line.sku,
      quantity: line.quantity,
      cost,
      partnerUnit,
      retailUnit: new Decimal(line.retailGross),
      innozanziProfitUnit: floor.contribution.plus(extraNet).toDecimalPlaces(2),
    });
  }
  const sum = (pick: (line: PackageLinePrice) => Decimal) => lines.reduce((total, line) => total.plus(pick(line).mul(line.quantity)), new Decimal(0));
  const costTotal = sum((line) => line.cost).toDecimalPlaces(2);
  const partnerTotal = sum((line) => line.partnerUnit).toDecimalPlaces(2);
  const retailTotal = sum((line) => line.retailUnit).toDecimalPlaces(2);
  const innozanziProfit = sum((line) => line.innozanziProfitUnit).toDecimalPlaces(2);
  let sellingPrice: Decimal;
  if (input.sellingPriceOverride !== null && input.sellingPriceOverride !== undefined && new Decimal(input.sellingPriceOverride).gt(0)) {
    sellingPrice = new Decimal(input.sellingPriceOverride).toDecimalPlaces(2);
    if (sellingPrice.lt(partnerTotal)) return { ok: false, reason: "The fixed selling price is below what the partner pays. Raise it or clear it." };
  } else {
    sellingPrice = roundRetailPrice(partnerTotal.mul(new Decimal(input.partnerMarginPercent).div(100).plus(1)), input.settings.rounding);
  }
  const partnerProfit = sellingPrice.minus(partnerTotal);
  return {
    ok: true,
    lines,
    costTotal,
    partnerTotal,
    sellingPrice,
    partnerProfit,
    partnerProfitPercent: partnerTotal.gt(0) ? partnerProfit.div(partnerTotal).mul(100).toDecimalPlaces(1) : new Decimal(0),
    innozanziProfit,
    retailTotal,
    aboveRetail: sellingPrice.gt(retailTotal),
  };
}
