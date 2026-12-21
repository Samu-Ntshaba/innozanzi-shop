import Link from "next/link";
import { redirect } from "next/navigation";
import { PartnerRequestForm } from "@/components/account/partnership-forms";
import { requireUser } from "@/domain/auth/session";
import { prisma } from "@/lib/prisma";

export default async function NewPartnerRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; sku?: string; title?: string }>;
}) {
  const ctx = await requireUser();
  const partner = await prisma.partnership.findFirst({
    where: { userId: ctx.user.id, status: { in: ["APPROVED", "CONDITIONALLY_APPROVED"] } },
    select: { id: true },
  });
  if (!partner) redirect("/account/partnership");
  const query = await searchParams;
  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <Link className="text-sm font-semibold text-sky-700 underline" href="/account/partner">
        Back to partner workspace
      </Link>
      <h1 className="mt-4 text-3xl font-black">Request products</h1>
      <p className="mt-2 text-slate-600">
        Ask Innozanzi for products to sell, a sourced alternative, recurring supply or project support. Your account
        manager responds with availability and an offer.
      </p>
      <PartnerRequestForm defaults={{ type: query.type, sku: query.sku?.slice(0, 100), title: query.title?.slice(0, 180) }} />
    </main>
  );
}
