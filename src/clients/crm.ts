import { HttpCore } from '../http';

export const CRM_API_URL = 'https://crm-api.pasipoti.com';

/**
 * Pasipoti CRM public API (pasipoti-crm-api `routes/publicApi.ts`, mounted at /api/public/v1).
 * The five routes that exist today, authenticated with a workspace API key (`X-API-Key`, created
 * in CRM > Settings > Integrations, scopes `read` / `write`), rate-limited to 300 requests/minute
 * per client address. Field lists mirror `services/publicShapes.ts`, which promises these fields
 * and no others. Ids are strings.
 */
export interface CrmDeal {
  id: string;
  name: string;
  status: string;
  pipelineId: string;
  stageId: string;
  value: number;
  currency: string;
  probability: number | null;
  companyId: string | null;
  companyName: string | null;
  ownerEmail: string | null;
  expectedClose: string | null;
  wonAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CrmLead {
  id: string;
  name: string;
  status: string;
  email: string | null;
  phone: string | null;
  companyName: string | null;
  source: string | null;
  ownerEmail: string | null;
  convertedDealId: string | null;
  createdAt: string;
}

export interface CrmCompany {
  id: string;
  name: string;
  type: string | null;
  province: string | null;
  district: string | null;
  country: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  customerSince: string | null;
  createdAt: string;
}

/** Keyset page: pass `nextCursor` back as `cursor`; null on the last page. */
export interface CrmPage<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}

export interface CrmListParams {
  /** 1-200, default 50. */
  limit?: number;
  cursor?: string | null;
  status?: string;
  /** Extra list filters the API accepts (see CRM listFilters). */
  [filter: string]: string | number | null | undefined;
}

export interface CrmClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class CrmClient {
  private readonly http: HttpCore;

  constructor(opts: CrmClientOptions) {
    this.http = new HttpCore({ baseUrl: `${(opts.baseUrl ?? CRM_API_URL).replace(/\/+$/, '')}/api/public/v1`, apiKey: opts.apiKey, timeoutMs: opts.timeoutMs, fetch: opts.fetch, userAgent: 'pasipoti-sdk/0.2' });
  }

  /** GET /deals (read) */
  listDeals(params: CrmListParams = {}): Promise<CrmPage<CrmDeal>> {
    return this.http.request('GET', '/deals', { query: { limit: 50, ...params } });
  }

  /** GET /deals/:dealId (read) */
  getDeal(dealId: string): Promise<CrmDeal> {
    return this.http.request('GET', `/deals/${encodeURIComponent(dealId)}`);
  }

  /** GET /leads (read) */
  listLeads(params: CrmListParams = {}): Promise<CrmPage<CrmLead>> {
    return this.http.request('GET', '/leads', { query: { limit: 50, ...params } });
  }

  /** POST /leads (write) — a website form or another tool sends a lead in. */
  createLead(lead: { name: string; email?: string; phone?: string; companyName?: string; source?: string; medium?: string; campaign?: string }): Promise<CrmLead> {
    return this.http.request('POST', '/leads', { body: lead });
  }

  /** GET /companies (read) */
  listCompanies(params: Pick<CrmListParams, 'limit' | 'cursor'> = {}): Promise<CrmPage<CrmCompany>> {
    return this.http.request('GET', '/companies', { query: { limit: 50, ...params } });
  }

  /** Iterate every page of a list. */
  async *paginate<T>(list: (p: CrmListParams) => Promise<CrmPage<T>>, params: CrmListParams = {}): AsyncGenerator<T> {
    let cursor: string | null | undefined = params.cursor;
    do {
      const page = await list.call(this, { ...params, cursor });
      for (const item of page.items) yield item;
      cursor = page.nextCursor;
    } while (cursor);
  }
}
