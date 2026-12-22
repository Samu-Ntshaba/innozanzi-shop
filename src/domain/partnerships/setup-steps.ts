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

type SetupInput = {
  partnershipId: string;
  status: string;
  suspendedAt: Date | null;
  terminatedAt: Date | null;
  agreement: { status: string; expiresAt: Date | null } | null;
  salesProfile: {
    status: string;
    publicSlug: string;
    displayName: string;
    publicCatalogueEnabled: boolean;
    logoDocumentId: string | null;
    contactName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  } | null;
  activeProducts: number;
  channelEnabled: boolean;
  now?: Date;
};

/** Pure: the ordered steps that take an approved partner to a live storefront. */
export function buildPartnerSetup(input: SetupInput): PartnerSetup {
  const now = input.now ?? new Date();
  const base = `/admin/partnerships/partners/${input.partnershipId}`;
  const agreementStatus = input.agreement?.status ?? null;
  const agreementLive = agreementStatus === "ACTIVE" && (!input.agreement?.expiresAt || input.agreement.expiresAt > now);
  const profile = input.salesProfile;
  const profileComplete = Boolean(
    profile?.displayName && profile.publicSlug && profile.logoDocumentId && profile.contactName && profile.contactEmail && profile.contactPhone,
  );
  const storefrontLive = Boolean(profile && profile.status === "ACTIVE" && profile.publicCatalogueEnabled);
  // Conditional approval is the normal state until the agreement is countersigned.
  const approved = ["APPROVED", "CONDITIONALLY_APPROVED"].includes(input.status) && !input.suspendedAt && !input.terminatedAt;

  const steps: PartnerSetupStep[] = [
    {
      key: "approved",
      label: "Partnership approved",
      done: approved,
      hint: input.terminatedAt || input.status === "TERMINATED"
        ? "This partnership was terminated. The partner must apply again."
        : "The partnership is suspended. Reinstate it below when the issue is resolved.",
      href: `${base}#access`,
      actionLabel: "Review status",
      waitingOn: "INNOZANZI",
    },
    {
      key: "agreement-sent",
      label: "Agreement sent to partner",
      done: Boolean(agreementStatus && agreementStatus !== "DRAFT" && agreementStatus !== "CANCELLED"),
      hint: "Send the standard partnership agreement. It takes one click.",
      href: `${base}/agreement`,
      actionLabel: "Send agreement",
      waitingOn: "INNOZANZI",
    },
    {
      key: "partner-signed",
      label: "Partner signed the agreement",
      done: agreementStatus === "AWAITING_INTERNAL_SIGNATURE" || agreementStatus === "ACTIVE",
      hint: "Waiting for the partner to sign in their Partner workspace. They were emailed a link.",
      href: `${base}/agreement`,
      actionLabel: "View agreement",
      waitingOn: "PARTNER",
    },
    {
      key: "countersigned",
      label: "Agreement countersigned by Innozanzi",
      done: agreementLive,
      hint: agreementStatus === "ACTIVE" ? "The agreement has expired. Renew it on the agreement page." : "The partner has signed. Countersign to activate the agreement.",
      href: `${base}/agreement`,
      actionLabel: "Countersign",
      waitingOn: "INNOZANZI",
    },
    {
      key: "channel",
      label: "Partner sales switched on",
      done: input.channelEnabled,
      hint: "Partner sales are switched off for everyone. Switch them on once in Sales channel settings.",
      href: "/admin/partnerships/sales-channel",
      actionLabel: "Open settings",
      waitingOn: "INNOZANZI",
    },
    {
      key: "profile",
      label: "Storefront details complete",
      done: profileComplete,
      hint: "Add the store name, web address, logo and contact details.",
      href: `${base}/sales-channel`,
      actionLabel: "Complete storefront",
      waitingOn: "INNOZANZI",
    },
    {
      key: "products",
      label: "Products added to their catalogue",
      done: input.activeProducts > 0,
      hint: "Choose which products this partner may sell.",
      href: `${base}/sales-channel/catalogue`,
      actionLabel: "Add products",
      waitingOn: "INNOZANZI",
    },
    {
      key: "live",
      label: "Storefront live",
      done: storefrontLive,
      hint: "Activate the storefront and turn on the public catalogue.",
      href: `${base}/sales-channel`,
      actionLabel: "Go live",
      waitingOn: "INNOZANZI",
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  return {
    steps,
    doneCount,
    next: steps.find((step) => !step.done) ?? null,
    selling: doneCount === steps.length,
    storefrontPath: storefrontLive && profile ? `/p/${profile.publicSlug}` : null,
  };
}

