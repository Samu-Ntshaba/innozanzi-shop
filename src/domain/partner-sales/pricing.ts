import Decimal from "decimal.js";
import type { PartnerCommissionMethod } from "@/generated/prisma/enums";
import { calculatePartnerCommission } from "@/domain/partner-sales/commission";
import {
  contributionAtPrice,
  protectedPrice,
  roundRetailPrice,
} from "@/domain/commerce/engine";
import {
  DEFAULT_COMMERCE,
  type CommerceSettings,
} from "@/domain/commerce/config";
import { partnerQuoteExpiry } from "@/domain/quotations/lifecycle";
import { assertPartnerCatalogueSourceSupported } from "@/domain/partner-sales/catalogue-policy";

export type PartnerPricingGateway = "PAYFAST" | "OZOW" | "EFT";

export type PartnerPricingItem = {
  id: string;
  sourceType?: string;
  sourceId?: string;
  title: string;
  quantity: number;
  cost: Decimal.Value;
  available: number;
  availabilityFingerprint?: string | null;
  currentAvailabilityFingerprint?: string | null;
};

export type PartnerPricingInput = {
  items: readonly PartnerPricingItem[];
  settings?: CommerceSettings;
  gateway?: PartnerPricingGateway;
  deliveryTotal?: Decimal.Value;
  discountTotal?: Decimal.Value;
  currency?: string;
  defaultCommissionMethod?: PartnerCommissionMethod;
  defaultCommissionValue?: Decimal.Value;
  commissionMethod?: PartnerCommissionMethod;
  commissionValue?: Decimal.Value;
  commissionOverrideReason?: string;
  approvedUnitPrices?: Record<string, Decimal.Value>;
  validUntil?: Date;
  calculatedAt?: Date;
};

export type PartnerPricingLine = PartnerPricingItem & {
  approvedGrossUnit: Decimal;
  protectedGrossUnit: Decimal;
  /** Lowest unit price that still protects Innozanzi's floor contribution after the partner margin. */
  partnerFloorGrossUnit: Decimal;
  netUnit: Decimal;
  vatUnit: Decimal;
  lineTotal: Decimal;
  vatTotal: Decimal;
  contribution: Decimal;
  fees: Decimal;
  reserve: Decimal;
  landed: Decimal;
};

export type PartnerPricingResult = {
  currency: string;
  gateway: PartnerPricingGateway;
  calculatedAt: Date;
  validUntil: Date;
  items: PartnerPricingLine[];
  subtotal: Decimal;
  vatTotal: Decimal;
  deliveryTotal: Decimal;
  discountTotal: Decimal;
  grandTotal: Decimal;
  netSale: Decimal;
  /** Net merchandise value after discount, excluding delivery: the base the partner margin is earned on. */
  commissionBasis: Decimal;
  fees: Decimal;
  reserve: Decimal;
  landed: Decimal;
  contribution: Decimal;
  commissionMethod: PartnerCommissionMethod;
  commissionValue: Decimal;
  commissionOverrideReason?: string;
  commissionAmount: Decimal;
  expectedContribution: Decimal;
};

export class PartnerPricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartnerPricingError";
  }
}

function money(value: Decimal.Value, label: string) {
  let decimal: Decimal;
  try {
    decimal = new Decimal(value);
  } catch {
    throw new PartnerPricingError(`${label} must be a finite amount.`);
  }
  if (!decimal.isFinite() || decimal.isNegative()) {
    throw new PartnerPricingError(`${label} must be a finite non-negative amount.`);
  }
  return decimal;
}

function positiveMoney(value: Decimal.Value, label: string) {
  const result = money(value, label);
  if (result.isZero()) throw new PartnerPricingError(`${label} must be positive.`);
  return result;
}

function decimalJson(value: Decimal) {
  return value.toFixed(2);
}

/**
 * Smallest unit price (to the cent, then the configured retail rounding) at
 * which Innozanzi still earns its protected floor contribution after paying a
 * percentage partner margin on the net unit price. With no percentage margin
 * this is simply the protected floor.
 */
export function partnerSafeGrossUnit(
  cost: Decimal,
  floorGross: Decimal,
  commissionRate: Decimal,
  vatRate: Decimal,
  settings: CommerceSettings,
  gateway: PartnerPricingGateway,
) {
  if (commissionRate.lte(0)) return floorGross;
  if (commissionRate.gte(1)) throw new PartnerPricingError("Percentage commission must be below 100%.");
  const target = new Decimal(contributionAtPrice(cost, floorGross, settings, gateway).contribution);
  const retained = (gross: Decimal) =>
    new Decimal(contributionAtPrice(cost, gross, settings, gateway).contribution).minus(
      gross.div(vatRate.plus(1)).mul(commissionRate),
    );
  let low = floorGross;
  let high = floorGross.div(new Decimal(1).minus(commissionRate)).mul("1.25").toDecimalPlaces(2, Decimal.ROUND_CEIL);
  for (let attempt = 0; retained(high).lt(target); attempt += 1) {
    if (attempt > 20) throw new PartnerPricingError("Fees, costs and commission leave no viable partner price.");
    high = high.mul(2);
  }
  // Binary search on whole cents.
  let lowCents = low.mul(100).floor();
  let highCents = high.mul(100).ceil();
  while (highCents.minus(lowCents).gt(1)) {
    const middle = lowCents.plus(highCents).div(2).floor();
    if (retained(middle.div(100)).gte(target)) highCents = middle;
    else lowCents = middle;
  }
  low = highCents.div(100);
  return Decimal.max(floorGross, roundRetailPrice(low, settings.rounding));
}

/**
 * Calculates the complete internal quote preview. Values returned here are
 * Admin-only; callers rendering client material must use clientPricingSnapshot.
 */
export function calculatePartnerPricing(input: PartnerPricingInput): PartnerPricingResult {
  if (!input.items.length) throw new PartnerPricingError("A partner quotation needs at least one item.");
  const settings = input.settings ?? DEFAULT_COMMERCE;
  const gateway = input.gateway ?? "PAYFAST";
  const calculatedAt = input.calculatedAt ?? new Date();
  const validUntil = input.validUntil ?? partnerQuoteExpiry(calculatedAt);
  if (validUntil <= calculatedAt) throw new PartnerPricingError("Quotation expiry must be in the future.");

  const deliveryTotal = money(input.deliveryTotal ?? 0, "Delivery total");
  const discountTotal = money(input.discountTotal ?? 0, "Discount total");
  const vatRate = settings.vatRegistered ? new Decimal(settings.vatPercent).div(100) : new Decimal(0);
  const lines: PartnerPricingLine[] = [];

  // Resolve the commission terms first: the suggested client price must leave
  // room for the partner margin without eroding Innozanzi's protected floor.
  const method = input.commissionMethod ?? input.defaultCommissionMethod ?? "PERCENTAGE";
  const value = money(input.commissionValue ?? input.defaultCommissionValue ?? 0, "Commission value");
  if (method === "PERCENTAGE" && value.gt(100)) throw new PartnerPricingError("Percentage commission cannot exceed 100%.");
  const commissionRate = method === "PERCENTAGE" ? value.div(100) : new Decimal(0);

  for (const item of input.items) {
    if (item.sourceType) assertPartnerCatalogueSourceSupported(item.sourceType);
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new PartnerPricingError(`Quantity for ${item.title} must be a positive whole number.`);
    }
    if (!Number.isFinite(item.available) || item.available < item.quantity) {
      throw new PartnerPricingError(`${item.title} is no longer sufficiently available.`);
    }
    const cost = positiveMoney(item.cost, `${item.title} cost`);
    const floor = protectedPrice(cost, settings, gateway === "EFT" ? "PAYFAST" : gateway);
    const partnerFloor = partnerSafeGrossUnit(cost, floor.gross, commissionRate, vatRate, settings, gateway);
    const requested = input.approvedUnitPrices?.[item.id];
    const approvedGrossUnit = requested === undefined ? partnerFloor : positiveMoney(requested, `${item.title} price`);
    if (approvedGrossUnit.lt(floor.gross)) {
      throw new PartnerPricingError(`${item.title} price cannot be below the protected floor of R ${floor.gross.toFixed(2)}.`);
    }
    const contribution = contributionAtPrice(cost, approvedGrossUnit, settings, gateway);
    const netUnit = approvedGrossUnit.div(vatRate.plus(1)).toDecimalPlaces(2);
    const vatUnit = approvedGrossUnit.minus(netUnit).toDecimalPlaces(2);
    lines.push({
      ...item,
      // Pricing always uses live cost and stock, so the approved version is
      // anchored to the evidence observed now. Payment later re-verifies
      // against this approval-time fingerprint, not the catalogue assignment's.
      availabilityFingerprint: item.currentAvailabilityFingerprint ?? item.availabilityFingerprint ?? null,
      approvedGrossUnit,
      protectedGrossUnit: floor.gross,
      partnerFloorGrossUnit: partnerFloor,
      netUnit,
      vatUnit,
      lineTotal: approvedGrossUnit.mul(item.quantity).toDecimalPlaces(2),
      vatTotal: vatUnit.mul(item.quantity).toDecimalPlaces(2),
      contribution: new Decimal(contribution.contribution),
      fees: new Decimal(contribution.fees),
      reserve: new Decimal(contribution.reserve),
      landed: new Decimal(contribution.landed),
    });
  }

  const subtotal = lines.reduce((sum, line) => sum.plus(line.netUnit.mul(line.quantity)), new Decimal(0)).toDecimalPlaces(2);
  const vatTotal = lines.reduce((sum, line) => sum.plus(line.vatTotal), new Decimal(0)).toDecimalPlaces(2);
  const netDelivery = deliveryTotal.div(vatRate.plus(1)).toDecimalPlaces(2);
  const netDiscount = discountTotal.div(vatRate.plus(1)).toDecimalPlaces(2);
  const netSale = subtotal.plus(netDelivery).minus(netDiscount).toDecimalPlaces(2);
  if (netSale.lte(0)) throw new PartnerPricingError("Quotation net sale must be positive.");
  const commissionBasis = Decimal.max(0, subtotal.minus(netDiscount)).toDecimalPlaces(2);
  const grandTotal = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0)).plus(deliveryTotal).minus(discountTotal).toDecimalPlaces(2);
  if (grandTotal.lte(0)) throw new PartnerPricingError("Quotation total must be positive.");

  const defaultMethod = input.defaultCommissionMethod ?? method;
  const defaultValue = money(input.defaultCommissionValue ?? value, "Default commission value");
  const override = method !== defaultMethod || !value.eq(defaultValue);
  const reason = input.commissionOverrideReason?.trim();
  if (override && (!reason || reason.length < 5)) {
    throw new PartnerPricingError("A commission override requires an audit reason.");
  }
  let commissionAmount: Decimal;
  try {
    commissionAmount = calculatePartnerCommission({ method, value, netSale: commissionBasis });
  } catch (error) {
    throw new PartnerPricingError(error instanceof Error ? error.message : "The commission could not be calculated.");
  }
  const contribution = lines.reduce((sum, line) => sum.plus(line.contribution.mul(line.quantity)), new Decimal(0)).plus(netDelivery).minus(netDiscount).toDecimalPlaces(2);
  const expectedContribution = contribution.minus(commissionAmount).toDecimalPlaces(2);
  if (expectedContribution.isNegative()) {
    throw new PartnerPricingError(
      `Expected Innozanzi contribution cannot be negative after commission: the partner margin of R ${commissionAmount.toFixed(2)} exceeds the R ${contribution.toFixed(2)} contribution at these prices. Raise the client price or lower the commission.`,
    );
  }

  return {
    currency: input.currency ?? "ZAR",
    gateway,
    calculatedAt,
    validUntil,
    items: lines,
    subtotal,
    vatTotal,
    deliveryTotal,
    discountTotal,
    grandTotal,
    netSale,
    commissionBasis,
    fees: lines.reduce((sum, line) => sum.plus(line.fees.mul(line.quantity)), new Decimal(0)),
    reserve: lines.reduce((sum, line) => sum.plus(line.reserve.mul(line.quantity)), new Decimal(0)),
    landed: lines.reduce((sum, line) => sum.plus(line.landed.mul(line.quantity)), new Decimal(0)),
    contribution,
    commissionMethod: method,
    commissionValue: value,
    commissionOverrideReason: reason,
    commissionAmount,
    expectedContribution,
  };
}

export function internalPricingSnapshot(result: PartnerPricingResult) {
  return {
    currency: result.currency,
    gateway: result.gateway,
    calculatedAt: result.calculatedAt.toISOString(),
    validUntil: result.validUntil.toISOString(),
    items: result.items.map((item) => ({
      id: item.id,
      sourceType: item.sourceType ?? null,
      sourceId: item.sourceId ?? null,
      title: item.title,
      quantity: item.quantity,
      cost: decimalJson(new Decimal(item.cost)),
      available: item.available,
      availabilityFingerprint: item.availabilityFingerprint ?? null,
      approvedGrossUnit: decimalJson(item.approvedGrossUnit),
      protectedGrossUnit: decimalJson(item.protectedGrossUnit),
      partnerFloorGrossUnit: decimalJson(item.partnerFloorGrossUnit),
      netUnit: decimalJson(item.netUnit),
      vatUnit: decimalJson(item.vatUnit),
      lineTotal: decimalJson(item.lineTotal),
      vatTotal: decimalJson(item.vatTotal),
      contribution: decimalJson(item.contribution),
      fees: decimalJson(item.fees),
      reserve: decimalJson(item.reserve),
      landed: decimalJson(item.landed),
    })),
    totals: {
      subtotal: decimalJson(result.subtotal),
      vatTotal: decimalJson(result.vatTotal),
      deliveryTotal: decimalJson(result.deliveryTotal),
      discountTotal: decimalJson(result.discountTotal),
      grandTotal: decimalJson(result.grandTotal),
      netSale: decimalJson(result.netSale),
      commissionBasis: decimalJson(result.commissionBasis),
      fees: decimalJson(result.fees),
      reserve: decimalJson(result.reserve),
      landed: decimalJson(result.landed),
      contribution: decimalJson(result.contribution),
      commissionAmount: decimalJson(result.commissionAmount),
      expectedContribution: decimalJson(result.expectedContribution),
    },
    commission: {
      method: result.commissionMethod,
      value: decimalJson(result.commissionValue),
      overrideReason: result.commissionOverrideReason ?? null,
    },
  };
}

export function clientPricingSnapshot(result: PartnerPricingResult, partner?: { displayName?: string | null; publicSlug?: string | null; themePreset?: string | null; contactName?: string | null; contactEmail?: string | null; contactPhone?: string | null; footerText?: string | null }, client?: { companyName?: string | null; contactName?: string | null; email?: string | null; phone?: string | null; vatNumber?: string | null; billingAddress?: unknown; deliveryAddress?: unknown; deliveryInstructions?: string | null }) {
  return {
    currency: result.currency,
    partner: { displayName: partner?.displayName ?? null, publicSlug: partner?.publicSlug ?? null, themePreset: partner?.themePreset ?? "DEFAULT", contactName: partner?.contactName ?? null, contactEmail: partner?.contactEmail ?? null, contactPhone: partner?.contactPhone ?? null, footerText: partner?.footerText ?? null },
    client: client ? { ...client } : undefined,
    validUntil: result.validUntil.toISOString(),
    items: result.items.map((item) => ({
      id: item.id,
      title: item.title,
      quantity: item.quantity,
      unitPrice: decimalJson(item.approvedGrossUnit),
      vatTotal: decimalJson(item.vatTotal),
      lineTotal: decimalJson(item.lineTotal),
    })),
    subtotal: decimalJson(result.subtotal),
    vatTotal: decimalJson(result.vatTotal),
    deliveryTotal: decimalJson(result.deliveryTotal),
    discountTotal: decimalJson(result.discountTotal),
    grandTotal: decimalJson(result.grandTotal),
    merchantDisclosure: "Quotation issued by Innozanzi on behalf of the partner. Payment and fulfilment are managed by Innozanzi.",
  };
}
