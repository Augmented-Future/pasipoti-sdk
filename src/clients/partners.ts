import type { TokenProvider } from '../auth';
import { HttpCore } from '../http';
import type {
  IsvPackage,
  IsvPackageVersion,
  LedgerPeriodSummary,
  LedgerRow,
  OrgInstall,
  PackageListing,
  PackageManifest,
  Paginated,
  PartnerProfile,
} from '../types/api';
import type { PlatformEvent as PartnerEventName } from '../types/events';

export const PARTNERS_API_URL = 'https://partners-api.pasipoti.com';

export interface PartnersClientOptions {
  /** Default https://partners-api.pasipoti.com */
  baseUrl?: string;
  /** Keycloak bearer: a user's token (`bearerToken`) or a service account (`clientCredentials`). */
  token: TokenProvider;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/**
 * Pasipoti Partners API (intsinzi-partners-backend, mounted at /api/v1). Every method below maps
 * to a route that exists in `src/restful/routes/{partner,packages,webhooks}.ts` as of 2026-11-18.
 *
 * The API scopes everything to the caller's org, read from the token's `organizationId` (or
 * `orgId`) claim, and enforces OAuth scopes when the token carries any (`partner:read`,
 * `ledger:read`, `packages:write`, `packages:install`, `webhooks:read|write`). Responses are
 * `{ success, message, data }`; this client returns `data`.
 */
export class PartnersClient {
  private readonly http: HttpCore;

  constructor(opts: PartnersClientOptions) {
    this.http = new HttpCore({ baseUrl: `${(opts.baseUrl ?? PARTNERS_API_URL).replace(/\/+$/, '')}/api/v1`, token: opts.token, timeoutMs: opts.timeoutMs, fetch: opts.fetch, userAgent: 'pasipoti-sdk/0.2' });
  }

  // ─── Partner self-service ─────────────────────────────────────────────────

  /** GET /partner/me (scope partner:read) */
  getPartnerProfile(): Promise<PartnerProfile> {
    return this.http.request('GET', '/partner/me');
  }

  /** GET /partner/ledger/summary (scope ledger:read, partner role area "money") */
  getLedgerSummary(): Promise<LedgerPeriodSummary[]> {
    return this.http.request('GET', '/partner/ledger/summary');
  }

  /** GET /partner/ledger — 20 rows per page. */
  listLedger(params: { page?: number; status?: LedgerRow['status']; period?: string } = {}): Promise<Paginated<LedgerRow>> {
    return this.http.request('GET', '/partner/ledger', { query: params });
  }

  // ─── Webhook subscriptions (legacy X-Pasipoti-Signature scheme; see webhooks.ts) ──

  /** POST /webhooks — you choose the secret; deliveries are signed `sha256=<hex HMAC of body>`. */
  subscribeWebhook(targetUrl: string, secret: string, events: PartnerEventName[]): Promise<{ id: number }> {
    return this.http.request('POST', '/webhooks', { body: { targetUrl, secret, events } });
  }

  listWebhooks(): Promise<{ id: number; targetUrl: string; events: string[]; isActive: boolean }[]> {
    return this.http.request('GET', '/webhooks');
  }

  deleteWebhook(subId: number): Promise<void> {
    return this.http.request('DELETE', `/webhooks/${subId}`);
  }

  // ─── Marketplace (org consumer) ───────────────────────────────────────────

  /** GET /marketplace/packages (scope packages:read) */
  listMarketplacePackages(): Promise<{ count: number; rows: PackageListing[] }> {
    return this.http.request('GET', '/marketplace/packages');
  }

  /** GET /marketplace/packages/:versionId/manifest (public) */
  getPackageManifest(versionId: number): Promise<PackageManifest> {
    return this.http.request('GET', `/marketplace/packages/${versionId}/manifest`);
  }

  /** GET /marketplace/installs */
  listOrgInstalls(): Promise<{ installs: unknown[]; installedVersionIds: number[] }> {
    return this.http.request('GET', '/marketplace/installs');
  }

  /** POST /marketplace/packages/:versionId/install (scope packages:install) */
  installPackage(versionId: number, consentedScopes: string[], configJson?: Record<string, string | boolean | number>): Promise<OrgInstall> {
    return this.http.request('POST', `/marketplace/packages/${versionId}/install`, { body: { consentedScopes, configJson: configJson ?? null } });
  }

  /** DELETE /marketplace/packages/:versionId/install (scope packages:install) */
  uninstallPackage(versionId: number): Promise<void> {
    return this.http.request('DELETE', `/marketplace/packages/${versionId}/install`);
  }

  // ─── ISV publisher ────────────────────────────────────────────────────────

  /** POST /isv/packages (scope packages:write) */
  createPackage(body: { slug: string; name: string; description?: string; kind?: 'managed' | 'unmanaged'; category?: string; homepageUrl?: string }): Promise<IsvPackage> {
    return this.http.request('POST', '/isv/packages', { body });
  }

  /** GET /isv/packages */
  listMyPackages(page = 1): Promise<Paginated<IsvPackage>> {
    return this.http.request('GET', '/isv/packages', { query: { page } });
  }

  /** POST /isv/packages/:packageId/versions (scope packages:write) — `manifest` is the JSON string of pasipoti.manifest.json. */
  publishVersion(packageId: number, body: { version: string; manifest: string; changelog?: string; artifactUrl?: string; signature?: string; escrowRef?: string }): Promise<IsvPackageVersion> {
    return this.http.request('POST', `/isv/packages/${packageId}/versions`, { body });
  }

  /** GET /isv/packages/:packageId/versions */
  listVersions(packageId: number): Promise<IsvPackageVersion[]> {
    return this.http.request('GET', `/isv/packages/${packageId}/versions`);
  }

  /**
   * PUT /isv/packages/:packageId/versions/:versionId/artifact?filename=&scope= (scope packages:write)
   * One file per call, raw bytes. Upload chunks first and `remoteEntry.js` last: uploading
   * remoteEntry.js is what points the version's remote URL at the bundle.
   */
  uploadArtifactFile(packageId: number, versionId: number, filename: string, content: Uint8Array, scope?: string): Promise<IsvPackageVersion> {
    return this.http.request('PUT', `/isv/packages/${packageId}/versions/${versionId}/artifact`, {
      query: { filename, scope },
      rawBody: content as unknown as BodyInit,
      headers: { 'content-type': 'application/octet-stream' },
    });
  }

  // ─── ISV developer loop (used by @pasipoti/cli) ───────────────────────────

  /** POST /isv/dev-session — installs your package on your own org pointing at `localUrl` for a few hours. */
  startDevSession(packageId: number, localUrl: string): Promise<{ message?: string; expiresAt?: string }> {
    return this.http.request('POST', '/isv/dev-session', { body: { packageId, localUrl } });
  }

  /** DELETE /isv/dev-session */
  endDevSession(packageId: number): Promise<unknown> {
    return this.http.request('DELETE', '/isv/dev-session', { body: { packageId } });
  }

  /** POST /isv/preview/:orgId — preview install on a managed client org. */
  createPreview(orgId: number, packageId: number, previewUrl: string): Promise<unknown> {
    return this.http.request('POST', `/isv/preview/${orgId}`, { body: { packageId, previewUrl } });
  }
}

/** @deprecated renamed to PartnersClient (the API it talks to is the Partners API). */
export const PasipotiClient = PartnersClient;
/** @deprecated */
export type PasipotiClientOptions = PartnersClientOptions;
