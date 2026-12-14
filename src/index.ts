// Auth
export { bearerToken, clientCredentials, tokenEndpoint, PasipotiAuthError, DEFAULT_KEYCLOAK_URL, DEFAULT_REALM } from './auth';
export type { TokenProvider, ClientCredentialsOptions } from './auth';

// HTTP
export { PasipotiApiError, unwrap } from './http';

// Clients (only endpoints that exist today)
export { PartnersClient, PasipotiClient, PARTNERS_API_URL } from './clients/partners';
export type { PartnersClientOptions, PasipotiClientOptions } from './clients/partners';
export { CrmClient, CRM_API_URL } from './clients/crm';
export type { CrmClientOptions, CrmDeal, CrmLead, CrmCompany, CrmPage, CrmListParams } from './clients/crm';
export { NewsletterClient, CONTACTS_API_URL } from './clients/newsletter';
export type { NewsletterClientOptions, NewsletterSubscriber } from './clients/newsletter';

// Webhooks
export {
  verifyWebhook,
  signStandardWebhook,
  WebhookVerificationError,
  createWebhookHandler,
  verifyLegacySha256Signature,
  verifyCrmWebhookSignature,
  verifyBoardWebhookSignature,
  verifyPayCallbackSignature,
  verifyAiEventSignature,
  verifyAccountOrgEventSignature,
  verifyPeopleEventSignature,
  verifyWebhookSignature,
} from './webhooks';
export type { PasipotiEvent } from './webhooks';

// Partner modules (browser; also importable alone from '@pasipoti/sdk/module')
export { createModuleEntry, defineTool, useHostUser, useHostCourses, useHostConfig } from './moduleEntry';
export type { HostUser, ToolDefinition, SlotHandler, ModuleEntryOptions } from './moduleEntry';

export { HOSTED_SLOTS } from './types/slots';
export type { SlotName, HostedSlotName, UnhostedSlotName, SlotContribution } from './types/slots';

export type {
  PartnerEventName,
  PartnerEventPayloads,
  PlatformEvent,
  PlatformEventPayloads,
  PartnerAppliedPayload,
  PartnerApprovedPayload,
  PartnerRejectedPayload,
  PartnerTierChangedPayload,
  PackageVersionApprovedPayload,
  PackageInstalledPayload,
  OrgInvoicePaidPayload,
} from './types/events';

export type {
  PartnerProfile,
  LedgerPeriodSummary,
  LedgerRow,
  PackageListing,
  PackageVersion,
  PackageManifest,
  OrgInstall,
  IsvPackage,
  IsvPackageVersion,
  Paginated,
} from './types/api';
