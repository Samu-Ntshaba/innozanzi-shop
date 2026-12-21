import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { DEFAULT_COMMERCE } from "@/domain/commerce/config";
import { protectedPrice } from "@/domain/commerce/engine";
import {
  DEFAULT_PARTNER_TIER_SETTINGS,
  effectiveDefaultCommission,
  evaluatePartnerTier,
  parsePartnerTierSettings,
  partnerAffordabilityBand,
  partnerTierFor,
  partnerWholesaleGuide,
} from "@/domain/partner-sales/tiers";

describe("partner tiers", () => {
  it("places monthly sales into small, medium and big trader tiers", () => {
    expect(partnerTierFor(0).key).toBe("SMALL");
    expect(partnerTierFor(24_999.99).key).toBe("SMALL");
    expect(partnerTierFor(25_000).key).toBe("MEDIUM");
    expect(partnerTierFor(99_999).key).toBe("MEDIUM");
    expect(partnerTierFor(100_000).key).toBe("BIG");
    expect(partnerTierFor(-50).key).toBe("SMALL");
  });

  it("earns a tier from paid sales averaged over the window", () => {
    // R90,000 over 90 days = R30,000 per month → Medium.
    const result = evaluatePartnerTier({ paidSalesInWindow: 90_000, paidSalesCount: 4 });
    expect(result.basis).toBe("PERFORMANCE");
    expect(result.tier.key).toBe("MEDIUM");
    expect(result.monthlyAverage.toNumber()).toBe(30_000);
    expect(result.next?.tier.key).toBe("BIG");
    expect(result.next?.remainingMonthly.toNumber()).toBe(70_000);
    expect(result.next?.progressPercent).toBe(30);
  });

  it("starts new partners from their declared volume but never at the top tier", () => {
    expect(evaluatePartnerTier({ paidSalesInWindow: 0, paidSalesCount: 0 }).basis).toBe("ENTRY");
    const declaredMedium = evaluatePartnerTier({ paidSalesInWindow: 0, paidSalesCount: 0, declaredMonthlyValue: 40_000 });
    expect(declaredMedium).toMatchObject({ basis: "DECLARED", tier: { key: "MEDIUM" } });
    const declaredHuge = evaluatePartnerTier({ paidSalesInWindow: 0, paidSalesCount: 0, declaredMonthlyValue: 5_000_000 });
    expect(declaredHuge.tier.key).toBe("MEDIUM");
  });

  it("uses real performance once the partner has paid sales, even below the declaration", () => {
    const result = evaluatePartnerTier({ paidSalesInWindow: 3_000, paidSalesCount: 1, declaredMonthlyValue: 500_000 });
    expect(result).toMatchObject({ basis: "PERFORMANCE", tier: { key: "SMALL" } });
  });

  it("reports no next tier at the top", () => {
    expect(evaluatePartnerTier({ paidSalesInWindow: 900_000, paidSalesCount: 12 }).next).toBeNull();
  });

  it("raises a percentage margin to the tier rate but never lowers a negotiated one", () => {
    const medium = DEFAULT_PARTNER_TIER_SETTINGS.tiers[1];
    expect(effectiveDefaultCommission({ method: "PERCENTAGE", value: 5 }, medium)).toMatchObject({ source: "TIER" });
    expect(effectiveDefaultCommission({ method: "PERCENTAGE", value: 5 }, medium).value.toNumber()).toBe(7.5);
    expect(effectiveDefaultCommission({ method: "PERCENTAGE", value: 12 }, medium).value.toNumber()).toBe(12);
    expect(effectiveDefaultCommission({ method: "FIXED_AMOUNT", value: 250 }, medium)).toMatchObject({ method: "FIXED_AMOUNT", source: "PROFILE" });
    expect(effectiveDefaultCommission({ method: "PERCENTAGE", value: 6 }, null).value.toNumber()).toBe(6);
  });

  it("exposes the affordability band per tier", () => {
    expect(partnerAffordabilityBand(DEFAULT_PARTNER_TIER_SETTINGS.tiers[0]).max?.toNumber()).toBe(5_000);
    expect(partnerAffordabilityBand(DEFAULT_PARTNER_TIER_SETTINGS.tiers[2]).max).toBeNull();
  });

  it("falls back to safe defaults for invalid stored settings", () => {
    expect(parsePartnerTierSettings({ windowDays: 90, tiers: [] })).toBe(DEFAULT_PARTNER_TIER_SETTINGS);
    const reversed = {
      windowDays: 90,
      tiers: DEFAULT_PARTNER_TIER_SETTINGS.tiers.map((tier, index) => ({ ...tier, minMonthlySales: [0, 50_000, 10_000][index] })),
    };
    expect(parsePartnerTierSettings(reversed)).toBe(DEFAULT_PARTNER_TIER_SETTINGS);
  });
});

describe("partner wholesale guide", () => {
  const medium = DEFAULT_PARTNER_TIER_SETTINGS.tiers[1];

  it("prices stock so the partner keeps their tier margin at Innozanzi retail", () => {
    const guide = partnerWholesaleGuide({ retailGross: 10_000, cost: 5_000, tier: medium, settings: DEFAULT_COMMERCE });
    expect(guide.suggestedGross.toNumber()).toBe(9_250);
    expect(guide.partnerMarginPercent.toNumber()).toBe(7.5);
    expect(guide.marginLimited).toBe(false);
  });

  it("never prices below Innozanzi's protected floor", () => {
    const cost = 9_000;
    const floor = Decimal.max(protectedPrice(cost, DEFAULT_COMMERCE, "PAYFAST").gross, protectedPrice(cost, DEFAULT_COMMERCE, "OZOW").gross);
    const guide = partnerWholesaleGuide({ retailGross: 10_000, cost, tier: medium, settings: DEFAULT_COMMERCE });
    expect(guide.suggestedGross.eq(floor)).toBe(true);
    expect(guide.marginLimited).toBe(true);
    expect(guide.partnerMarginPercent.lt(7.5)).toBe(true);
  });
});
