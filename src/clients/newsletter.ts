import { HttpCore } from '../http';

export const CONTACTS_API_URL = 'https://contacts-api.pasipoti.com';

/**
 * Pasipoti Newsletter public API (pasipoti-contacts-api `routes/newsletterApi.ts`, mounted at
 * /api/public/v1/newsletter). Workspace API key in `X-API-Key` (`read` or `write`), 300 requests
 * per minute. Every call is scoped to the key's workspace; a list id from another workspace
 * answers 404.
 *
 * Base URL: contacts-api is the backend for both Contacts and Newsletter. Pass `baseUrl` if your
 * deployment serves it elsewhere.
 */
export interface NewsletterSubscriber {
  email: string;
  status: string;
  source?: string;
  consentAt?: string | null;
  lastSentAt?: string | null;
  lastOpenedAt?: string | null;
  lastClickedAt?: string | null;
}

export interface NewsletterClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class NewsletterClient {
  private readonly http: HttpCore;

  constructor(opts: NewsletterClientOptions) {
    this.http = new HttpCore({ baseUrl: `${(opts.baseUrl ?? CONTACTS_API_URL).replace(/\/+$/, '')}/api/public/v1/newsletter`, apiKey: opts.apiKey, timeoutMs: opts.timeoutMs, fetch: opts.fetch, userAgent: 'pasipoti-sdk/0.2' });
  }

  /** GET /whoami — confirm a key works before wiring anything. */
  whoami(): Promise<{ workspace: string; keyName: string; scopes: string[] }> {
    return this.http.request('GET', '/whoami');
  }

  /** GET /lists */
  lists(): Promise<{ lists: { id: number; name: string; optInMode: string }[] }> {
    return this.http.request('GET', '/lists');
  }

  /**
   * POST /subscribers (write). `consentNote` is REQUIRED (3-255 chars): say where the permission came
   * from ("Signed up on example.com footer form"). It is stored against the person. Omitting
   * `listId` uses the workspace's default API list.
   */
  subscribe(input: { email: string; consentNote: string; listId?: number; firstName?: string | null; lastName?: string | null; ip?: string | null; userAgent?: string | null }): Promise<{ created: boolean; subscriber: { id: number; email: string; status: string } }> {
    return this.http.request('POST', '/subscribers', { body: input });
  }

  /** GET /subscribers/:email (read) */
  getSubscriber(email: string, listId?: number): Promise<{ subscriber: NewsletterSubscriber }> {
    return this.http.request('GET', `/subscribers/${encodeURIComponent(email)}`, { query: { listId } });
  }

  /** POST /subscribers/:email/unsubscribe (write). Always answers `{ unsubscribed: true }`, even for unknown addresses. */
  unsubscribe(email: string, listId?: number): Promise<{ unsubscribed: true }> {
    return this.http.request('POST', `/subscribers/${encodeURIComponent(email)}/unsubscribe`, { body: listId ? { listId } : {} });
  }

  /** GET /campaigns (read) — sending/sent campaigns with stats. limit max 100. */
  campaigns(limit = 25): Promise<{ campaigns: Array<{ id: number; name: string; subject: string; status: string; sentAt: string | null; recipientCount: number; archiveUrl: string | null; stats: unknown }> }> {
    return this.http.request('GET', '/campaigns', { query: { limit } });
  }

  /** POST /automations/:automationId/enroll (write) — put an existing subscriber into a manual-trigger automation. */
  enroll(automationId: number, email: string): Promise<{ enrolled: boolean }> {
    return this.http.request('POST', `/automations/${automationId}/enroll`, { body: { email } });
  }
}
