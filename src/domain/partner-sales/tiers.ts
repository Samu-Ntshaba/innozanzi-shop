import Decimal from "decimal.js";
import { z } from "zod";
import { protectedPrice } from "@/domain/commerce/engine";
import type { CommerceSettings } from "@/domain/commerce/config";

/**
 * Partner trading tiers.
 *
 * A partner's tier is earned from verified sales performance (paid partner
 * quotations over a trailing window) and drives three things:
 *
 *  1. the default partner margin (commission %) Innozanzi applies when it
 *     approves a quotation for that partner;
 *  2. the affordability band used to recommend products the partner can
 *     realistically sell (unit price ceiling);
 *  3. the growth target the partner sees on their dashboard.
 *
 * New partners without sales history start from the monthly value they
 * declared when applying, capped below the top tier so the top tier is only
 * ever reached through real, paid sales.
 */

export const PARTNER_TIER_KEYS = ["SMALL", "MEDIUM", "BIG"] as const;
export type PartnerTierKey = (typeof PARTNER_TIER_KEYS)[number];

export const partnerTierDefinitionSchema = z.object({
  key: z.enum(PARTNER_TIER_KEYS),
  label: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300),
  /** Average monthly paid sales (ZAR, VAT inclusive) needed to qualify. */
  minMonthlySales: z.number().finite().min(0),
  /** Default partner margin, as a percentage of the net merchandise sale. */
  commissionPercent: z.number().finite().min(0).max(50),
  /** Highest unit price recommended to partners in this tier; null = no ceiling. */
  maxRecommendedUnitPrice: z.number().finite().positive().nullable(),
});

export type PartnerTierDefinition = z.infer<typeof partnerTierDefinitionSchema>;

export const partnerTierSettingsSchema = z.object({
  windowDays: z.number().int().min(30).max(365).default(90),
  tiers: z
    .array(partnerTierDefinitionSchema)
    .length(PARTNER_TIER_KEYS.length)
    .superRefine((tiers, context) => {
      tiers.forEach((tier, index) => {
        if (tier.key !== PARTNER_TIER_KEYS[index]) {
          context.addIssue({ code: "custom", path: [index, "key"], message: "Tiers must be ordered SMALL, MEDIUM, BIG." });
        }
        if (index === 0 && tier.minMonthlySales !== 0) {
          context.addIssue({ code: "custom", path: [index, "minMonthlySales"], message: "The entry tier must start at zero." });
        }
        if (index > 0 && tier.minMonthlySales <= tiers[index - 1].minMonthlySales) {
          context.addIssue({ code: "custom", path: [index, "minMonthlySales"], message: "Tier thresholds must increase." });
        }
        if (index > 0 && tier.commissionPercent < tiers[index - 1].commissionPercent) {
          context.addIssue({ code: "custom", path: [index, "commissionPercent"], message: "Higher tiers cannot earn a lower margin." });
        }
      });
    }),
});

export type PartnerTierSettings = z.infer<typeof partnerTierSettingsSchema>;

export const DEFAULT_PARTNER_TIER_SETTINGS: PartnerTierSettings = Object.freeze(
  partnerTierSettingsSchema.parse({
    windowDays: 90,
    tiers: [
      {
        key: "SMALL",
        label: "Small trader",
        description: "Starting out: focus on fast-moving, affordable products and build a steady client base.",
        minMonthlySales: 0,
        commissionPercent: 5,
        maxRecommendedUnitPrice: 5_000,
      },
      {
        key: "MEDIUM",
        label: "Medium trader",
        description: "Consistent sales: access mid-range business hardware and a better margin.",
        minMonthlySales: 25_000,
        commissionPercent: 7.5,
        maxRecommendedUnitPrice: 20_000,
      },
      {
        key: "BIG",
        label: "Big trader",
        description: "High volume: the full catalogue, premium products and the best partner margin.",
        minMonthlySales: 100_000,
        commissionPercent: 10,
        maxRecommendedUnitPrice: null,
      },
    ],
  }),
) as PartnerTierSettings;

export function parsePartnerTierSettings(value: unknown): PartnerTierSettings {
  const parsed = partnerTierSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_PARTNER_TIER_SETTINGS;
}

function nonNegative(value: Decimal.Value | null | undefined) {
  if (value === null || value === undefined) return new Decimal(0);
  const decimal = new Decimal(value);
  return decimal.isFinite() && decimal.gt(0) ? decimal : new Decimal(0);
}

/** Highest tier whose threshold the monthly sales value meets. */
export function partnerTierFor(monthlySales: Decimal.Value, settings: PartnerTierSettings = DEFAULT_PARTNER_TIER_SETTINGS) {
  const value = nonNegative(monthlySales);
  let match = settings.tiers[0];
  for (const tier of settings.tiers) if (value.gte(tier.minMonthlySales)) match = tier;
  return match;
}

export type PartnerTierEvaluationInput = {
  /** Sum of paid, non-reversed partner sales inside the window (VAT inclusive). */
  paidSalesInWindow: Decimal.Value;
  /** Number of paid partner sales inside the window. */
  paidSalesCount: number;
  /** Monthly purchasing value the partner declared on their application. */
  declaredMonthlyValue?: Decimal.Value | null;
  settings?: PartnerTierSettings;
};

export type PartnerTierEvaluation = {
  tier: PartnerTierDefinition;
  basis: "PERFORMANCE" | "DECLARED" | "ENTRY";
  windowDays: number;
  monthlyAverage: Decimal;
  paidSalesInWindow: Decimal;
  paidSalesCount: number;
  next: {
    tier: PartnerTierDefinition;
    monthlyTarget: Decimal;
    remainingMonthly: Decimal;
    progressPercent: number;
  } | null;
};

export function evaluatePartnerTier(input: PartnerTierEvaluationInput): PartnerTierEvaluation {
  const settings = input.settings ?? DEFAULT_PARTNER_TIER_SETTINGS;
  const months = new Decimal(settings.windowDays).div(30);
  const paidSalesInWindow = nonNegative(input.paidSalesInWindow).toDecimalPlaces(2);
  const paidSalesCount = Math.max(0, Math.trunc(input.paidSalesCount || 0));
  const monthlyAverage = paidSalesInWindow.div(months).toDecimalPlaces(2);
  const performanceTier = partnerTierFor(monthlyAverage, settings);

  let tier = performanceTier;
  let basis: PartnerTierEvaluation["basis"] = paidSalesCount > 0 ? "PERFORMANCE" : "ENTRY";
  if (paidSalesCount === 0) {
    const declared = nonNegative(input.declaredMonthlyValue);
    if (declared.gt(0)) {
      // A declaration can place a new partner at most one step below the top
      // tier; the top tier must be earned with paid sales.
      const declaredTier = partnerTierFor(declared, settings);
      const cap = settings.tiers[settings.tiers.length - 2];
      tier = declaredTier.minMonthlySales > cap.minMonthlySales ? cap : declaredTier;
      basis = "DECLARED";
    }
  }

  const index = settings.tiers.findIndex((candidate) => candidate.key === tier.key);
  const nextTier = settings.tiers[index + 1];
  const next = nextTier
    ? (() => {
        const monthlyTarget = new Decimal(nextTier.minMonthlySales);
        const remainingMonthly = Decimal.max(0, monthlyTarget.minus(monthlyAverage)).toDecimalPlaces(2);
        const progressPercent = monthlyTarget.isZero()
          ? 100
          : Math.min(100, Math.max(0, monthlyAverage.div(monthlyTarget).mul(100).toDecimalPlaces(0).toNumber()));
        return { tier: nextTier, monthlyTarget, remainingMonthly, progressPercent };
      })()
    : null;

  return { tier, basis, windowDays: settings.windowDays, monthlyAverage, paidSalesInWindow, paidSalesCount, next };
}

/**
 * The default commission Innozanzi applies when approving a partner quote.
 * A percentage profile earns at least its tier margin, so partners are
 * rewarded automatically as they grow, while a better negotiated rate is
 * never reduced. Fixed-amount agreements are left untouched.
 */
export function effectiveDefaultCommission(
  profile: { method: "PERCENTAGE" | "FIXED_AMOUNT"; value: Decimal.Value },
  tier: Pick<PartnerTierDefinition, "commissionPercent"> | null | undefined,
): { method: "PERCENTAGE" | "FIXED_AMOUNT"; value: Decimal; source: "PROFILE" | "TIER" } {
  const profileValue = nonNegative(profile.value);
  if (profile.method !== "PERCENTAGE" || !tier) return { method: profile.method, value: profileValue, source: "PROFILE" };
  const tierValue = new Decimal(tier.commissionPercent);
  return tierValue.gt(profileValue)
    ? { method: "PERCENTAGE", value: tierValue, source: "TIER" }
    : { method: "PERCENTAGE", value: profileValue, source: "PROFILE" };
}

/** Unit price range of products recommended to a partner in this tier. */
export function partnerAffordabilityBand(tier: Pick<PartnerTierDefinition, "maxRecommendedUnitPrice">) {
  return { min: new Decimal(0), max: tier.maxRecommendedUnitPrice === null ? null : new Decimal(tier.maxRecommendedUnitPrice) };
}

/**
 * Price at which Innozanzi sells stock to a partner so the partner keeps their
 * tier margin when reselling at Innozanzi's own retail price. It never goes
 * below Innozanzi's protected floor for the product's cost; when the floor
 * wins, the partner's margin on that product is smaller than their tier rate.
 */
export function partnerWholesaleGuide(input: {
  retailGross: Decimal.Value;
  cost?: Decimal.Value | null;
  tier: Pick<PartnerTierDefinition, "commissionPercent">;
  settings: CommerceSettings;
}) {
  const retailGross = new Decimal(input.retailGross);
  if (!retailGross.isFinite() || retailGross.lte(0)) throw new Error("A positive retail price is required.");
  const margin = new Decimal(input.tier.commissionPercent).div(100);
  const atTierMargin = retailGross.mul(new Decimal(1).minus(margin)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let floorGross: Decimal | null = null;
  if (input.cost !== null && input.cost !== undefined && new Decimal(input.cost).gt(0)) {
    const payfast = protectedPrice(input.cost, input.settings, "PAYFAST").gross;
    const ozow = protectedPrice(input.cost, input.settings, "OZOW").gross;
    floorGross = Decimal.max(payfast, ozow);
  }
  const suggestedGross = floorGross ? Decimal.max(atTierMargin, floorGross) : atTierMargin;
  const partnerMarginPercent = retailGross.minus(suggestedGross).div(retailGross).mul(100).toDecimalPlaces(2);
  return {
    retailGross,
    suggestedGross,
    floorGross,
    partnerMarginPercent,
    marginLimited: Boolean(floorGross && floorGross.gt(atTierMargin)),
  };
}
