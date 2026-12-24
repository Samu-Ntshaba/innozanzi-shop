import type { CommerceSettings } from "@/domain/commerce/config";
import { getCommerceSettings } from "@/domain/commerce/settings";
import { partnerTierForPartnership } from "@/domain/partner-sales/tier-service";
import { prisma } from "@/lib/prisma";
import { type PackagePrice, type PackagePriceProblem, type PackageTier, priceRawPackage } from "./pricing";

const productSelect = {
  id: true,
  name: true,
  sku: true,
  costPrice: true,
  regularPrice: true,
  salePrice: true,
  saleStartsAt: true,
  saleEndsAt: true,
  stockStatus: true,
  status: true,
  deletedAt: true,
} as const;

type PackageProduct = {
  id: string;
  name: string;
  sku: string;
  costPrice: { toString(): string } | null;
  regularPrice: { toString(): string };
  salePrice: { toString(): string } | null;
  saleStartsAt: Date | null;
  saleEndsAt: Date | null;
  stockStatus: string;
  status: string;
  deletedAt: Date | null;
};

export function currentRetail(product: PackageProduct, now = new Date()) {
  const onSale = product.salePrice && (!product.saleStartsAt || product.saleStartsAt <= now) && (!product.saleEndsAt || product.saleEndsAt > now);
  return String(onSale ? product.salePrice : product.regularPrice);
}

export function isSellable(product: PackageProduct) {
  return product.status === "PUBLISHED" && !product.deletedAt && ["IN_STOCK", "LOW_STOCK"].includes(product.stockStatus);
}

const packageInclude = {
  items: { include: { product: { select: productSelect } }, orderBy: { id: "asc" as const } },
  _count: { select: { orders: true } },
};

type LoadedPackage = NonNullable<Awaited<ReturnType<typeof loadPackageRow>>>;

function loadPackageRow(id: string) {
  return prisma.partnerPackage.findUnique({ where: { id }, include: packageInclude });
}

export function pricePackage(pkg: LoadedPackage, settings: CommerceSettings): PackagePrice | PackagePriceProblem {
  return priceRawPackage({
    lines: pkg.items.map((item) => ({
      productId: item.productId,
      name: item.product.name,
      sku: item.product.sku,
      quantity: item.quantity,
      cost: item.product.costPrice ? item.product.costPrice.toString() : null,
      retailGross: currentRetail(item.product),
    })),
    extraMarginPercent: pkg.extraMarginPercent.toString(),
    partnerMarginPercent: pkg.partnerMarginPercent.toString(),
    sellingPriceOverride: pkg.sellingPriceOverride?.toString() ?? null,
    settings,
  });
}

export type PricedPackage = {
  pkg: LoadedPackage;
  price: PackagePrice | PackagePriceProblem;
  available: boolean;
  unavailableItems: string[];
};

function withPrice(pkg: LoadedPackage, settings: CommerceSettings): PricedPackage {
  const unavailableItems = pkg.items.filter((item) => !isSellable(item.product)).map((item) => item.product.name);
  return { pkg, price: pricePackage(pkg, settings), available: unavailableItems.length === 0 && pkg.items.length > 0, unavailableItems };
}

export async function getPricedPackage(id: string) {
  const [pkg, settings] = await Promise.all([loadPackageRow(id), getCommerceSettings()]);
  return pkg ? withPrice(pkg, settings) : null;
}

export async function listPricedPackages(where: { tier?: PackageTier; statuses?: ("ACTIVE" | "DRAFT" | "ARCHIVED")[] } = {}) {
  const [rows, settings] = await Promise.all([
    prisma.partnerPackage.findMany({
      where: { ...(where.tier ? { tier: where.tier } : {}), ...(where.statuses ? { status: { in: where.statuses } } : {}) },
      include: packageInclude,
      orderBy: [{ tier: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    getCommerceSettings(),
  ]);
  return rows.map((row) => withPrice(row, settings));
}

export type PartnerPackageAccess =
  | { state: "NONE" }
  | { state: "SIGN"; partnershipId: string; tier: PackageTier }
  | { state: "AWAITING_ACCEPTANCE"; partnershipId: string; tier: PackageTier }
  | { state: "INACTIVE"; partnershipId: string; tier: PackageTier; reason: string }
  | { state: "OPEN"; partnershipId: string; tier: PackageTier };

/** Size from the approval decision; older partners fall back to their sales tier. */
export async function partnerPackageTier(partnership: { id: string; packageTier: PackageTier | null }): Promise<PackageTier> {
  if (partnership.packageTier) return partnership.packageTier;
  const evaluated = await partnerTierForPartnership(partnership.id).catch(() => null);
  return (evaluated?.tier.key as PackageTier | undefined) ?? "SMALL";
}

/** Whether a user's packages are open: signed by them, accepted by us, partnership in good standing. */
export async function partnerPackageAccess(userId: string, now = new Date()): Promise<PartnerPackageAccess> {
  const partnership = await prisma.partnership.findFirst({
    where: { userId, status: { in: ["APPROVED", "CONDITIONALLY_APPROVED", "SUSPENDED"] } },
    orderBy: { approvedAt: "desc" },
    select: { id: true, status: true, suspendedAt: true, packageTier: true, agreement: { select: { status: true, expiresAt: true } } },
  });
  if (!partnership) return { state: "NONE" };
  const tier = await partnerPackageTier(partnership);
  const base = { partnershipId: partnership.id, tier };
  if (partnership.status === "SUSPENDED" || partnership.suspendedAt) return { state: "INACTIVE", ...base, reason: "Your partnership is suspended. Please contact your account manager." };
  const agreement = partnership.agreement;
  if (!agreement || agreement.status === "DRAFT" || agreement.status === "AWAITING_PARTNER_SIGNATURE") return { state: "SIGN", ...base };
  if (agreement.status === "AWAITING_INTERNAL_SIGNATURE") return { state: "AWAITING_ACCEPTANCE", ...base };
  if (agreement.status !== "ACTIVE") return { state: "INACTIVE", ...base, reason: "Your agreement is not active. Please contact your account manager." };
  if (agreement.expiresAt && agreement.expiresAt <= now) return { state: "INACTIVE", ...base, reason: "Your agreement has expired. Please contact your account manager to renew it." };
  return { state: "OPEN", ...base };
}
