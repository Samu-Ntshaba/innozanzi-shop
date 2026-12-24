import { prisma } from "@/lib/prisma";

/** Products that can go into a package: published, with a cost price. */
export function packageProductOptions() {
  return prisma.product.findMany({
    where: { status: "PUBLISHED", deletedAt: null, costPrice: { not: null } },
    select: { id: true, name: true, sku: true },
    orderBy: { name: "asc" },
    take: 2000,
  });
}
