import { prisma } from "@/lib/prisma";
import { DEFAULT_PARTNER_MARGIN, type PackageTier } from "./pricing";

type Pick = "low" | "mid" | "high";
type Template = { name: string; description: string; tier: PackageTier; items: { kind: keyof typeof KINDS; quantity: number; pick: Pick }[] };

/** Product kinds matched by whole word in the product name. */
const KINDS = {
  laptop: ["laptop", "notebook"],
  desktop: ["desktop", "all-in-one", "aio", "mini pc", "tower pc"],
  monitor: ["monitor"],
  printer: ["printer"],
  router: ["router"],
  switch: ["switch"],
  ups: ["ups", "uninterruptible"],
  mouse: ["mouse", "keyboard and mouse", "combo"],
} as const;

const ACCESSORY_WORDS = /\b(bag|sleeve|backpack|charger|adapter|adaptor|stand|cable|case|cover|battery|toner|ink|cartridge|skin|protector|mount|bracket|dock|riser|nintendo|wall socket|light)\b/i;

export const STARTER_TEMPLATES: Template[] = [
  {
    name: "Small Office Starter",
    description: "Everything a new small office needs on day one: a laptop, a printer and reliable internet.",
    tier: "SMALL",
    items: [
      { kind: "laptop", quantity: 1, pick: "low" },
      { kind: "printer", quantity: 1, pick: "low" },
      { kind: "router", quantity: 1, pick: "low" },
    ],
  },
  {
    name: "Remote Worker Kit",
    description: "A comfortable work-from-home setup: laptop, second screen and mouse.",
    tier: "SMALL",
    items: [
      { kind: "laptop", quantity: 1, pick: "mid" },
      { kind: "monitor", quantity: 1, pick: "low" },
      { kind: "mouse", quantity: 1, pick: "low" },
    ],
  },
  {
    name: "Growing Team Pack",
    description: "Kit out a team of five with laptops, shared printing and office networking.",
    tier: "MEDIUM",
    items: [
      { kind: "laptop", quantity: 5, pick: "mid" },
      { kind: "printer", quantity: 1, pick: "mid" },
      { kind: "switch", quantity: 1, pick: "mid" },
      { kind: "router", quantity: 1, pick: "mid" },
    ],
  },
  {
    name: "Office Upgrade",
    description: "Three desktop workstations with screens and backup power.",
    tier: "MEDIUM",
    items: [
      { kind: "desktop", quantity: 3, pick: "mid" },
      { kind: "monitor", quantity: 3, pick: "mid" },
      { kind: "ups", quantity: 1, pick: "mid" },
    ],
  },
  {
    name: "Business Rollout",
    description: "A twenty-laptop rollout with networking, printing and backup power.",
    tier: "BIG",
    items: [
      { kind: "laptop", quantity: 20, pick: "high" },
      { kind: "switch", quantity: 2, pick: "high" },
      { kind: "ups", quantity: 2, pick: "high" },
      { kind: "printer", quantity: 2, pick: "high" },
    ],
  },
  {
    name: "Branch Office",
    description: "Set up a ten-seat branch: desktops, screens, networking and printing.",
    tier: "BIG",
    items: [
      { kind: "desktop", quantity: 10, pick: "high" },
      { kind: "monitor", quantity: 10, pick: "mid" },
      { kind: "router", quantity: 1, pick: "high" },
      { kind: "printer", quantity: 1, pick: "high" },
    ],
  },
];

type Candidate = { id: string; name: string; price: number };

export function matchesKind(name: string, words: readonly string[]) {
  if (ACCESSORY_WORDS.test(name)) return false;
  return words.some((word) => new RegExp(`\\b${word.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`, "i").test(name));
}

export function pickCandidate(candidates: Candidate[], pick: Pick) {
  if (!candidates.length) return null;
  const sorted = [...candidates].sort((a, b) => a.price - b.price);
  const position = pick === "low" ? 0.2 : pick === "mid" ? 0.5 : 0.8;
  return sorted[Math.min(sorted.length - 1, Math.floor(position * sorted.length))];
}

/** Build the suggested starter packages from in-stock catalogue products. Returns how many were created. */
export async function createStarterPackages() {
  const products = await prisma.product.findMany({
    where: { status: "PUBLISHED", deletedAt: null, stockStatus: { in: ["IN_STOCK", "LOW_STOCK"] }, costPrice: { not: null } },
    select: { id: true, name: true, regularPrice: true },
    take: 5000,
  });
  const byKind = new Map<string, Candidate[]>();
  for (const [kind, words] of Object.entries(KINDS)) {
    byKind.set(kind, products.filter((product) => matchesKind(product.name, words)).map((product) => ({ id: product.id, name: product.name, price: Number(product.regularPrice) })));
  }
  const existing = new Set((await prisma.partnerPackage.findMany({ select: { name: true } })).map((row) => row.name));
  let created = 0;
  for (const [index, template] of STARTER_TEMPLATES.entries()) {
    if (existing.has(template.name)) continue;
    const items = new Map<string, number>();
    for (const item of template.items) {
      const chosen = pickCandidate(byKind.get(item.kind) ?? [], item.pick);
      if (chosen) items.set(chosen.id, (items.get(chosen.id) ?? 0) + item.quantity);
    }
    if (items.size < 2) continue;
    await prisma.partnerPackage.create({
      data: {
        name: template.name,
        description: template.description,
        tier: template.tier,
        status: "DRAFT",
        partnerMarginPercent: DEFAULT_PARTNER_MARGIN[template.tier],
        sortOrder: index,
        items: { create: [...items].map(([productId, quantity]) => ({ productId, quantity })) },
      },
    });
    created += 1;
  }
  return created;
}
