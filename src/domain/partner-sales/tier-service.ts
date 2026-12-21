import Decimal from "decimal.js";
import { prisma } from "@/lib/prisma";
import {
  evaluatePartnerTier,
  parsePartnerTierSettings,
  partnerAffordabilityBand,
  type PartnerTierEvaluation,
  type PartnerTierSettings,
} from "./tiers";

export const PARTNER_TIER_SETTINGS_KEY = "partner_sales.tiers.v1";

/** Sales that were paid but later unwound do not count toward a tier. */
const UNWOUND_CASE_STATUSES = ["REFUNDED", "CANCELLED", "DISPUTED"] as const;

type TierDatabase = Pick<typeof prisma, "siteSetting" | "partnerQuoteCase" | "partnership">;

export async function partnerTierSettings(db: Pick<typeof prisma, "siteSetting"> = prisma): Promise<PartnerTierSettings> {
  const row = await db.siteSetting.findUnique({ where: { key: PARTNER_TIER_SETTINGS_KEY }, select: { value: true } });
  return parsePartnerTierSettings(row?.value);
}

export async function partnerTierForPartnership(
  partnershipId: string,
  db: TierDatabase = prisma,
  now = new Date(),
): Promise<PartnerTierEvaluation> {
  const settings = await partnerTierSettings(db);
  const since = new Date(now.getTime() - settings.windowDays * 24 * 60 * 60 * 1000);
  const [paidCases, partnership] = await Promise.all([
    db.partnerQuoteCase.findMany({
      where: { partnershipId, paidAt: { gte: since, lte: now }, status: { notIn: [...UNWOUND_CASE_STATUSES] } },
      select: { acceptedQuotation: { select: { grandTotal: true } }, activeQuotation: { select: { grandTotal: true } } },
    }),
    db.partnership.findUnique({
      where: { id: partnershipId },
      select: { sourceApplication: { select: { estimatedMonthlyValue: true } } },
    }),
  ]);
  const paidSalesInWindow = paidCases.reduce(
    (sum, item) => sum.plus(String(item.acceptedQuotation?.grandTotal ?? item.activeQuotation?.grandTotal ?? 0)),
    new Decimal(0),
  );
  return evaluatePartnerTier({
    paidSalesInWindow,
    paidSalesCount: paidCases.length,
    declaredMonthlyValue: partnership?.sourceApplication?.estimatedMonthlyValue
      ? String(partnership.sourceApplication.estimatedMonthlyValue)
      : null,
    settings,
  });
}

export type PartnerProductRecommendation = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  price: string;
  category: string;
  image: string | null;
  matchesInterest: boolean;
};

function currentPrice(product: { regularPrice: unknown; salePrice: unknown; saleStartsAt: Date | null; saleEndsAt: Date | null }, now: Date) {
  const saleActive =
    product.salePrice !== null &&
    product.salePrice !== undefined &&
    (!product.saleStartsAt || product.saleStartsAt <= now) &&
    (!product.saleEndsAt || product.saleEndsAt > now);
  return new Decimal(String(saleActive ? product.salePrice : product.regularPrice));
}

/**
 * Published, in-stock products inside the partner's affordability band.
 * Products in the categories the partner said they trade in are ranked first.
 */
export async function partnerProductRecommendations(
  input: { evaluation: PartnerTierEvaluation; interests: readonly string[]; limit?: number },
  db: Pick<typeof prisma, "product"> = prisma,
  now = new Date(),
): Promise<PartnerProductRecommendation[]> {
  const band = partnerAffordabilityBand(input.evaluation.tier);
  const products = await db.product.findMany({
    where: {
      status: "PUBLISHED",
      stockStatus: { in: ["IN_STOCK", "LOW_STOCK"] },
      ...(band.max ? { regularPrice: { lte: band.max.mul(1.25).toFixed(2) } } : {}),
    },
    select: {
      id: true,
      name: true,
      sku: true,
      slug: true,
      regularPrice: true,
      salePrice: true,
      saleStartsAt: true,
      saleEndsAt: true,
      category: { select: { name: true } },
      images: { select: { path: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 },
    },
    orderBy: { updatedAt: "desc" },
    take: 120,
  });
  const interests = input.interests.map((value) => value.trim().toLowerCase()).filter((value) => value.length >= 3);
  const matches = (category: string, name: string) => {
    const haystack = `${category} ${name}`.toLowerCase();
    return interests.some((interest) => haystack.includes(interest) || interest.includes(category.toLowerCase()));
  };
  return products
    .map((product) => ({ product, price: currentPrice(product, now) }))
    .filter(({ price }) => price.gt(0) && (!band.max || price.lte(band.max)))
    .map(({ product, price }) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      slug: product.slug,
      price: price.toFixed(2),
      category: product.category?.name ?? "General",
      image: product.images[0]?.path ?? null,
      matchesInterest: interests.length ? matches(product.category?.name ?? "", product.name) : false,
    }))
    .sort((a, b) => Number(b.matchesInterest) - Number(a.matchesInterest))
    .slice(0, input.limit ?? 6);
}
