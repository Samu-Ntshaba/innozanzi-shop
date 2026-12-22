import Link from "next/link";
import { AdminPage, EmptyState, Panel, StatusBadge, buttonClass, tableClass } from "@/components/admin/admin-ui";
import { requirePermission } from "@/domain/auth/session";
import { partnerSalesSettings } from "@/domain/partner-sales/settings";
import { buildPartnerSetup } from "@/domain/partnerships/setup-steps";
import { prisma } from "@/lib/prisma";

const FILTERS = {
  all: "All partners",
  action: "Need setup",
  selling: "Selling",
} as const;
type Filter = keyof typeof FILTERS;

export default async function Partners({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requirePermission("partnership.view");
  const requested = (await searchParams).filter;
  const filter: Filter = requested && requested in FILTERS ? (requested as Filter) : "all";
  const [rows, settings] = await Promise.all([
    prisma.partnership.findMany({
      include: {
        owner: { select: { name: true, email: true } },
        partnershipType: { select: { name: true } },
        sourceApplication: { select: { tradingName: true, registeredBusinessName: true } },
        agreement: { select: { status: true, expiresAt: true } },
        salesProfile: {
          select: {
            status: true,
            publicSlug: true,
            displayName: true,
            publicCatalogueEnabled: true,
            logoDocumentId: true,
            contactName: true,
            contactEmail: true,
            contactPhone: true,
            _count: { select: { catalogueAssignments: { where: { status: "ACTIVE" } } } },
          },
        },
        _count: { select: { requests: { where: { status: { in: ["SUBMITTED", "RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED"] } } } } },
      },
      orderBy: { approvedAt: "desc" },
      take: 500,
    }),
    partnerSalesSettings(),
  ]);
  const partners = rows.map((row) => ({
    row,
    setup: buildPartnerSetup({
      partnershipId: row.id,
      status: row.status,
      suspendedAt: row.suspendedAt,
      terminatedAt: row.terminatedAt,
      agreement: row.agreement,
      salesProfile: row.salesProfile,
      activeProducts: row.salesProfile?._count.catalogueAssignments ?? 0,
      channelEnabled: settings.enabled,
    }),
  }));
  const ended = (status: string) => status === "TERMINATED";
  const visible = partners.filter(({ row, setup }) =>
    filter === "selling" ? setup.selling : filter === "action" ? !setup.selling && !ended(row.status) : true,
  );

  return (
    <AdminPage
      title="Partners"
      description="Every approved partner, how far their setup is, and what to do next."
      actions={
        <Link className={buttonClass} href="/admin/partnerships/partners/new">
          Add partner manually
        </Link>
      }
    >
      <nav aria-label="Partner filters" className="flex flex-wrap gap-2">
        {(Object.keys(FILTERS) as Filter[]).map((key) => (
          <Link
            aria-current={key === filter ? "page" : undefined}
            className={`border px-3 py-2 text-sm font-semibold ${key === filter ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-sky-500"}`}
            href={`/admin/partnerships/partners?filter=${key}`}
            key={key}
          >
            {FILTERS[key]}
          </Link>
        ))}
      </nav>
      {visible.length ? (
        <Panel className="p-0">
          <table className={tableClass}>
            <thead>
              <tr>
                <th>Partner</th>
                <th>Setup</th>
                <th>Next step</th>
                <th>Open requests</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ row, setup }) => {
                const name = row.sourceApplication.tradingName ?? row.sourceApplication.registeredBusinessName ?? row.owner.name ?? row.owner.email;
                return (
                  <tr key={row.id}>
                    <td>
                      <Link className="font-semibold text-slate-950 hover:text-sky-700" href={`/admin/partnerships/partners/${row.id}`}>
                        {name}
                      </Link>
                      <span className="block text-xs text-slate-500">
                        {row.partnerNumber} · {row.partnershipType.name}
                      </span>
                    </td>
                    <td className="min-w-32">
                      <div aria-hidden="true" className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full bg-emerald-500" style={{ width: `${Math.round((setup.doneCount / setup.steps.length) * 100)}%` }} />
                      </div>
                      <span className="text-xs text-slate-500">
                        {setup.doneCount}/{setup.steps.length} done
                      </span>
                    </td>
                    <td>
                      {ended(row.status) ? (
                        <span className="text-sm text-slate-500">—</span>
                      ) : setup.next ? (
                        <Link className={`text-sm font-semibold ${setup.next.waitingOn === "PARTNER" ? "text-amber-700" : "text-sky-700"}`} href={setup.next.href}>
                          {setup.next.waitingOn === "PARTNER" ? "Waiting: " : ""}
                          {setup.next.label} →
                        </Link>
                      ) : setup.storefrontPath ? (
                        <a className="text-sm font-semibold text-emerald-700" href={setup.storefrontPath} rel="noreferrer" target="_blank">
                          Selling · view storefront ↗
                        </a>
                      ) : null}
                    </td>
                    <td>{row._count.requests ? <Link className="font-semibold text-sky-700" href="/admin/partnerships/requests?view=reply">{row._count.requests}</Link> : "0"}</td>
                    <td>
                      <StatusBadge value={row.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ) : (
        <EmptyState description="No partners match this filter." title="Nothing here" />
      )}
    </AdminPage>
  );
}
