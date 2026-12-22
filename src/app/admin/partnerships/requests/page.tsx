import Link from "next/link";
import type { PartnerRequestStatus } from "@/generated/prisma/client";
import { AdminPage, EmptyState, Panel, StatusBadge, tableClass } from "@/components/admin/admin-ui";
import { requirePermission } from "@/domain/auth/session";
import { prisma } from "@/lib/prisma";

const VIEWS = {
  reply: {
    label: "Needs your reply",
    statuses: ["SUBMITTED", "RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED", "DECLINED"],
    empty: "Nothing to reply to. New partner requests will appear here.",
  },
  waiting: {
    label: "Waiting on partner",
    statuses: ["OFFER_SENT"],
    empty: "No offers are waiting for a partner's answer.",
  },
  done: {
    label: "Done",
    statuses: ["ACCEPTED", "CONVERTED_TO_QUOTATION", "CONVERTED_TO_ORDER", "FULFILLED", "CANCELLED", "CLOSED"],
    empty: "No finished requests yet.",
  },
} satisfies Record<string, { label: string; statuses: PartnerRequestStatus[]; empty: string }>;
type View = keyof typeof VIEWS;

export default async function PartnerRequests({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requirePermission("partnership.request.view");
  const requested = (await searchParams).view;
  const view: View = requested && requested in VIEWS ? (requested as View) : "reply";
  const [rows, counts] = await Promise.all([
    prisma.partnerRequest.findMany({
      where: { status: { in: VIEWS[view].statuses } },
      include: {
        partnership: {
          select: {
            id: true,
            owner: { select: { name: true, email: true } },
            sourceApplication: { select: { tradingName: true, registeredBusinessName: true } },
          },
        },
        items: { select: { description: true, quantity: true }, take: 3 },
        _count: { select: { items: true } },
      },
      orderBy: view === "reply" ? [{ urgency: "desc" }, { createdAt: "asc" }] : [{ updatedAt: "desc" }],
      take: 200,
    }),
    Promise.all((Object.keys(VIEWS) as View[]).map((key) => prisma.partnerRequest.count({ where: { status: { in: VIEWS[key].statuses } } }))),
  ]);

  return (
    <AdminPage title="Partner requests" description="Partners ask for products here. Reply with an offer; they accept it and pay.">
      <nav aria-label="Request views" className="flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((key, index) => (
          <Link
            aria-current={key === view ? "page" : undefined}
            className={`border px-3 py-2 text-sm font-semibold ${key === view ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-sky-500"}`}
            href={`/admin/partnerships/requests?view=${key}`}
            key={key}
          >
            {VIEWS[key].label}
            <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${key === view ? "bg-white/20" : "bg-slate-100"}`}>{counts[index]}</span>
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <Panel className="p-0">
          <table className={tableClass}>
            <thead>
              <tr>
                <th>Request</th>
                <th>Partner</th>
                <th>Received</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const partner = row.partnership.sourceApplication.tradingName ?? row.partnership.sourceApplication.registeredBusinessName ?? row.partnership.owner.name ?? row.partnership.owner.email;
                const summary = row.items.map((item) => `${item.quantity} × ${item.description}`).join(", ");
                return (
                  <tr key={row.id}>
                    <td>
                      <Link className="font-semibold text-slate-950 hover:text-sky-700" href={`/admin/partnerships/requests/${row.id}`}>
                        {row.title}
                      </Link>
                      {row.urgency !== "NORMAL" ? (
                        <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">{row.urgency.toLowerCase()}</span>
                      ) : null}
                      <span className="block text-xs text-slate-500">
                        {summary || row.requestNumber}
                        {row._count.items > row.items.length ? ` +${row._count.items - row.items.length} more` : ""}
                      </span>
                    </td>
                    <td>
                      <Link className="text-sky-700 hover:underline" href={`/admin/partnerships/partners/${row.partnership.id}`}>
                        {partner}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">{row.createdAt.toLocaleDateString("en-ZA")}</td>
                    <td>
                      <StatusBadge value={row.status} />
                    </td>
                    <td className="text-right">
                      <Link className="whitespace-nowrap font-semibold text-sky-700" href={`/admin/partnerships/requests/${row.id}`}>
                        {view === "reply" ? "Reply →" : "Open →"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ) : (
        <EmptyState description={VIEWS[view].empty} title="All clear" />
      )}
    </AdminPage>
  );
}
