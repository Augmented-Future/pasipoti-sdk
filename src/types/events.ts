// Events the Partners API webhook bus can deliver today (legacy scheme A).
// Source of truth: intsinzi-partners-backend/src/services/EventBusService.ts (VALID_EVENTS).
// Only partner.applied, partner.approved, partner.tier_upgraded and partner.tier_downgraded have an
// emit() call site as of 2026-11-18; the rest are accepted for subscription but never fired.
export type PartnerEventName =
  | 'partner.applied'
  | 'partner.approved'
  | 'partner.rejected'
  | 'partner.tier_upgraded'
  | 'partner.tier_downgraded'
  | 'package.version.approved'
  | 'package.installed'
  | 'org.invoice.paid';

/** @deprecated renamed PartnerEventName (platform events now follow ops/interop/WEBHOOK_STANDARD.md). */
export type PlatformEvent = PartnerEventName;

export interface PartnerAppliedPayload {
  partnerId: number;
  organizationId: number;
}

export interface PartnerApprovedPayload {
  partnerId: number;
}

export interface PartnerRejectedPayload {
  partnerId: number;
  notes?: string;
}

export interface PartnerTierChangedPayload {
  partnerId: number;
  oldTier: string;
  newTier: string;
  newRevenueShareRate: number;
  /** Present on upgrades. */
  track?: string;
}

export interface PackageVersionApprovedPayload {
  packageId: number;
  versionId: number;
  version: string;
}

export interface PackageInstalledPayload {
  packageId: number;
  versionId: number;
  organizationId: number;
  installedAt: string;
}

export interface OrgInvoicePaidPayload {
  organizationId: number;
  invoiceId: number;
  amount: number;
  currency: string;
  paidAt: string;
}

export interface PartnerEventPayloads {
  'partner.applied': PartnerAppliedPayload;
  'partner.approved': PartnerApprovedPayload;
  'partner.rejected': PartnerRejectedPayload;
  'partner.tier_upgraded': PartnerTierChangedPayload;
  'partner.tier_downgraded': PartnerTierChangedPayload;
  'package.version.approved': PackageVersionApprovedPayload;
  'package.installed': PackageInstalledPayload;
  'org.invoice.paid': OrgInvoicePaidPayload;
}

/** @deprecated */
export type PlatformEventPayloads = PartnerEventPayloads;
