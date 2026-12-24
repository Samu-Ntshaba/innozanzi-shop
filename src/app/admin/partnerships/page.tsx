/* eslint-disable react-hooks/purity */
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/domain/auth/session";
import { AdminPage, MetricCard, Panel } from "@/components/admin/admin-ui";
import { partnershipAdminActions } from "@/domain/partnerships/admin-links";

export default async function PartnershipDashboard() {
  await requirePermission("partnership.view");
  const [
    submitted,
    review,
    approved,
    suspended,
    expiring,
    requests,
    accepted,
    converted,
    tracks,
  ] = await Promise.all([
    prisma.partnershipApplication.count({ where: { status: "SUBMITTED" } }),
    prisma.partnershipApplication.count({
      where: {
        status: {
          in: [
            "UNDER_REVIEW",
            "DUE_DILIGENCE",
            "DOCUMENTS_REQUIRED",
            "CHANGES_REQUESTED",
          ],
        },
      },
    }),
    prisma.partnership.count({
      where: { status: { in: ["APPROVED", "CONDITIONALLY_APPROVED"] } },
    }),
    prisma.partnership.count({ where: { status: "SUSPENDED" } }),
    prisma.partnershipApplicationDocument.count({
      where: {
        expiryDate: { lte: new Date(Date.now() + 30 * 86400000) },
        status: "ACCEPTED",
      },
    }),
    prisma.partnerRequest.count(),
    prisma.partnerRequest.count({ where: { status: "ACCEPTED" } }),
    prisma.partnerRequest.count({
      where: {
        status: { in: ["CONVERTED_TO_QUOTATION", "CONVERTED_TO_ORDER"] },
      },
    }),
    prisma.partnershipApplication.groupBy({
      by: ["partnershipTypeId"],
      _count: true,
    }),
  ]);
  const conversion = accepted ? Math.round((converted / accepted) * 100) : 0;
  const [needsReply, toCountersign, notSelling] = await Promise.all([
    prisma.partnerRequest.count({
      where: { status: { in: ["SUBMITTED", "RECEIVED", "ASSIGNED", "SOURCING", "AWAITING_SUPPLIER", "RESPONSE_READY", "CHANGES_REQUESTED", "DECLINED"] } },
    }),
    prisma.partnershipAgreement.count({ where: { status: "AWAITING_INTERNAL_SIGNATURE" } }),
    prisma.partnership.count({
      where: {
        status: { in: ["APPROVED", "CONDITIONALLY_APPROVED"] },
        suspendedAt: null,
        terminatedAt: null,
        OR: [{ salesProfile: null }, { salesProfile: { OR: [{ status: { not: "ACTIVE" } }, { publicCatalogueEnabled: false }] } }],
      },
    }),
  ]);
  const todo = [
    { label: "Applications to review", count: submitted, href: "/admin/partnerships/applications" },
    { label: "Product requests to reply to", count: needsReply, href: "/admin/partnerships/requests?view=reply" },
    { label: "Agreements to countersign", count: toCountersign, href: "/admin/partnerships/partners?filter=action" },
    { label: "Partners not selling yet", count: notSelling, href: "/admin/partnerships/partners?filter=action" },
  ];
  return (
    <AdminPage
      title="Sales partners"
      description="Register partners, review applications and manage the approved sales network."
    >
      <Panel title="To do" description="Open a card to deal with it. Each partner's page shows the exact next step.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {todo.map((item) => (
            <Link
              className={`rounded-lg border p-4 transition hover:border-sky-500 ${item.count ? "border-sky-300 bg-sky-50" : "border-slate-200"}`}
              href={item.href}
              key={item.label}
            >
              <span className={`block text-3xl font-semibold ${item.count ? "text-sky-800" : "text-slate-400"}`}>{item.count}</span>
              <span className="mt-1 block text-sm font-semibold text-slate-800">{item.label} →</span>
            </Link>
          ))}
        </div>
      </Panel>
      <Panel
        title="Partner onboarding"
        description="Prospective partners apply for permission. Admin can also register an already-approved partner and send a secure account invitation."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {partnershipAdminActions.map((action) => (
            <Link
              className={`rounded-lg border p-4 transition hover:border-sky-500 ${action.primary ? "border-sky-600 bg-sky-50" : "border-slate-200"}`}
              href={action.href}
              key={action.href}
            >
              <strong
                className={action.primary ? "text-sky-800" : "text-slate-900"}
              >
                {action.label} →
              </strong>
              <span className="mt-2 block text-sm leading-5 text-slate-600">
                {action.description}
              </span>
            </Link>
          ))}
        </div>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="New applications"
          value={submitted}
          detail="Awaiting review"
        />
        <MetricCard
          label="Review workload"
          value={review}
          detail="Due diligence or changes"
        />
        <MetricCard
          label="Approved partners"
          value={approved}
          detail="Active relationships"
        />
        <MetricCard
          label="Suspended"
          value={suspended}
          detail="Access restricted"
        />
        <MetricCard
          label="Expiring documents"
          value={expiring}
          detail="Within 30 days"
        />
        <MetricCard
          label="Partner requests"
          value={requests}
          detail="All time"
        />
        <MetricCard
          label="Request conversion"
          value={`${conversion}%`}
          detail="Accepted to commercial flow"
        />
        <MetricCard
          label="Tracks represented"
          value={tracks.length}
          detail="Programme coverage"
        />
      </div>
      <Panel>
        <h2 className="font-bold">Partner operations</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Link
            className="border p-4 font-semibold hover:border-sky-500"
            href="/admin/partnerships/requests"
          >
            Manage partner requests →
          </Link>
          <Link
            className="border p-4 font-semibold hover:border-sky-500"
            href="/admin/partnerships/partners"
          >
            Compliance and terms →
          </Link>
        </div>
      </Panel>
    </AdminPage>
  );
}
