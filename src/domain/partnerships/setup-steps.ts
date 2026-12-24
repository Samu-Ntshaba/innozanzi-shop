export type PartnerSetupStep = {
  key: string;
  label: string;
  done: boolean;
  /** What to do next, in plain words, shown while the step is open. */
  hint: string;
  href: string;
  actionLabel: string;
  /** Who has to act: staff can fix it here, or we are waiting on the partner. */
  waitingOn: "INNOZANZI" | "PARTNER";
};

export type PartnerSetup = {
  steps: PartnerSetupStep[];
  doneCount: number;
  next: PartnerSetupStep | null;
  selling: boolean;
  storefrontPath: string | null;
};

export type SetupInput = {
  partnershipId: string;
  status: string;
  suspendedAt: Date | null;
  terminatedAt: Date | null;
  packageTier: string | null;
  agreement: { status: string; expiresAt: Date | null } | null;
  /** Live packages for this partner's size. */
  packagesForTier: number;
  salesProfile?: { status: string; publicSlug: string; publicCatalogueEnabled: boolean } | null;
  now?: Date;
};

const SIZE_LABEL: Record<string, string> = { SMALL: "small", MEDIUM: "medium", BIG: "big" };

/** Pure: the few steps from approval to a partner who can order packages. */
export function buildPartnerSetup(input: SetupInput): PartnerSetup {
  const now = input.now ?? new Date();
  const base = `/admin/partnerships/partners/${input.partnershipId}`;
  const agreementStatus = input.agreement?.status ?? null;
  const agreementLive = agreementStatus === "ACTIVE" && (!input.agreement?.expiresAt || input.agreement.expiresAt > now);
  // Conditional approval is the normal state until the agreement is accepted.
  const approved = ["APPROVED", "CONDITIONALLY_APPROVED"].includes(input.status) && !input.suspendedAt && !input.terminatedAt;

  const steps: PartnerSetupStep[] = [
    {
      key: "approved",
      label: "Partner approved",
      done: approved,
      hint: input.terminatedAt || input.status === "TERMINATED"
        ? "This partnership was terminated. The partner must apply again."
        : "The partnership is suspended. Reinstate it below when the issue is resolved.",
      href: `${base}#access`,
      actionLabel: "Review status",
      waitingOn: "INNOZANZI",
    },
    {
      key: "size",
      label: input.packageTier ? `Business size: ${SIZE_LABEL[input.packageTier] ?? input.packageTier}` : "Business size chosen",
      done: Boolean(input.packageTier),
      hint: "Choose small, medium or big. It decides which packages they see.",
      href: `${base}#size`,
      actionLabel: "Choose size",
      waitingOn: "INNOZANZI",
    },
    {
      key: "agreement-sent",
      label: "Agreement sent",
      done: Boolean(agreementStatus && agreementStatus !== "DRAFT" && agreementStatus !== "CANCELLED"),
      hint: "Send the partner agreement. It takes one click.",
      href: `${base}/agreement`,
      actionLabel: "Send agreement",
      waitingOn: "INNOZANZI",
    },
    {
      key: "partner-signed",
      label: "Partner signed",
      done: agreementStatus === "AWAITING_INTERNAL_SIGNATURE" || agreementStatus === "ACTIVE",
      hint: "Waiting for the partner to sign on screen. They were emailed a link.",
      href: `${base}/agreement`,
      actionLabel: "View agreement",
      waitingOn: "PARTNER",
    },
    {
      key: "accepted",
      label: "Accepted by Innozanzi",
      done: agreementLive,
      hint: agreementStatus === "ACTIVE" ? "The agreement has expired. Renew it on the agreement page." : "The partner has signed. Accept them to open their packages.",
      href: `${base}/agreement`,
      actionLabel: agreementStatus === "ACTIVE" ? "Renew" : "Accept partner",
      waitingOn: "INNOZANZI",
    },
    {
      key: "packages",
      label: "Packages available for their size",
      done: input.packagesForTier > 0,
      hint: "There are no live packages for this size yet. Add or publish one.",
      href: "/admin/partnerships/packages",
      actionLabel: "Manage packages",
      waitingOn: "INNOZANZI",
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const profile = input.salesProfile;
  return {
    steps,
    doneCount,
    next: steps.find((step) => !step.done) ?? null,
    selling: doneCount === steps.length,
    storefrontPath: profile && profile.status === "ACTIVE" && profile.publicCatalogueEnabled ? `/p/${profile.publicSlug}` : null,
  };
}
