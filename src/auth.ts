/**
 * Auth for calls to Pasipoti APIs.
 *
 * Today's auth (Nov 2026) is Keycloak OIDC, realm `learnershood`. The old email+password
 * `/api/v1/auth/signin` this SDK and the CLI used in May no longer exists for these APIs.
 *
 * - Server-to-server: a Keycloak confidential client with "Service accounts enabled" uses the OAuth2
 *   client-credentials grant. `clientCredentials()` fetches and caches that token and refreshes it
 *   shortly before expiry.
 * - On behalf of a person: pass the user's Keycloak access token with `bearerToken()` (or any
 *   function that returns a fresh one, e.g. from your OIDC library).
 * - X-API-Key: CRM and Newsletter public APIs take a workspace API key instead (see the clients).
 */
export type TokenProvider = () => Promise<string>;

export const DEFAULT_KEYCLOAK_URL = 'https://auth.pasipoti.com';
export const DEFAULT_REALM = 'learnershood';

/** A fixed bearer token (a user's access token, or a token you manage yourself). */
export function bearerToken(token: string | (() => string | Promise<string>)): TokenProvider {
  return async () => (typeof token === 'function' ? token() : token);
}

export interface ClientCredentialsOptions {
  clientId: string;
  clientSecret: string;
  /** Default https://auth.pasipoti.com */
  keycloakUrl?: string;
  /** Default learnershood */
  realm?: string;
  /** Full token endpoint; overrides keycloakUrl/realm. */
  tokenUrl?: string;
  /** Space-separated OAuth scopes to request (must be assigned to the client in Keycloak). */
  scope?: string;
  /** Refresh this many seconds before expiry. Default 30. */
  refreshSkewSec?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

export class PasipotiAuthError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'PasipotiAuthError';
  }
}

export function tokenEndpoint(keycloakUrl = DEFAULT_KEYCLOAK_URL, realm = DEFAULT_REALM): string {
  return `${keycloakUrl.replace(/\/+$/, '')}/realms/${encodeURIComponent(realm)}/protocol/openid-connect/token`;
}

/**
 * OAuth2 client-credentials against Keycloak. Concurrent callers share one in-flight token request.
 *
 * Note for the Partners API: it reads the partner's org from an `organizationId` claim. A service
 * account only carries it if the Keycloak client has a hardcoded-claim mapper for it (see README).
 */
export function clientCredentials(opts: ClientCredentialsOptions): TokenProvider & { invalidate(): void } {
  const url = opts.tokenUrl ?? tokenEndpoint(opts.keycloakUrl, opts.realm);
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const skew = (opts.refreshSkewSec ?? 30) * 1000;
  let cached: { token: string; expiresAt: number } | null = null;
  let inflight: Promise<string> | null = null;

  async function fetchToken(): Promise<string> {
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: opts.clientId, client_secret: opts.clientSecret });
    if (opts.scope) form.set('scope', opts.scope);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 10_000);
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: form.toString(),
        signal: controller.signal,
      });
    } catch (err) {
      throw new PasipotiAuthError(`Could not reach the token endpoint: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) {
      throw new PasipotiAuthError(`Token request failed: ${body.error_description || body.error || `HTTP ${res.status}`}`, res.status);
    }
    cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 60) * 1000 };
    return body.access_token;
  }

  const provider = (async () => {
    if (cached && now() < cached.expiresAt - skew) return cached.token;
    if (!inflight) inflight = fetchToken().finally(() => { inflight = null; });
    return inflight;
  }) as TokenProvider & { invalidate(): void };
  provider.invalidate = () => { cached = null; };
  return provider;
}
