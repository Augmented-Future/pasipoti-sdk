import type { TokenProvider } from './auth';

/** Error from a Pasipoti API (non-2xx). `code` is the envelope `error.code` when the API sends one. */
export class PasipotiApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | undefined,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'PasipotiApiError';
  }
}

export interface HttpOptions {
  baseUrl: string;
  /** Bearer auth (Keycloak). */
  token?: TokenProvider;
  /** X-API-Key auth (CRM / Newsletter public APIs). */
  apiKey?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  userAgent?: string;
}

/**
 * Pasipoti APIs answer in three shapes today: `{ status, data }` (CRM, Account, Contacts — and the
 * target envelope), `{ success, message, data }` (Partners, main API) and bare bodies. Return `data`
 * when present, else the body.
 */
export function unwrap<T>(body: unknown): T {
  if (body && typeof body === 'object' && 'data' in (body as Record<string, unknown>)) return (body as { data: T }).data;
  return body as T;
}

export class HttpCore {
  private readonly baseUrl: string;
  constructor(private readonly opts: HttpOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
  }

  async request<T>(method: string, path: string, init: { query?: Record<string, unknown>; body?: unknown; rawBody?: BodyInit; headers?: Record<string, string> } = {}): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    const url = `${this.baseUrl}${path}${qs.toString() ? `?${qs}` : ''}`;
    const headers: Record<string, string> = { accept: 'application/json', ...(init.headers ?? {}) };
    if (this.opts.userAgent) headers['user-agent'] = this.opts.userAgent;
    if (this.opts.token) headers.authorization = `Bearer ${await this.opts.token()}`;
    if (this.opts.apiKey) headers['x-api-key'] = this.opts.apiKey;
    let body: BodyInit | undefined = init.rawBody;
    if (init.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(init.body);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 15_000);
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(url, { method, headers, body, signal: controller.signal });
    } catch (err) {
      const aborted = (err as Error)?.name === 'AbortError';
      throw new PasipotiApiError(0, aborted ? `Request to ${path} timed out` : `Network error calling ${path}: ${(err as Error)?.message ?? err}`, aborted ? 'TIMEOUT' : 'NETWORK', null);
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    if (!res.ok) {
      const msg = (parsed && typeof parsed === 'object' && (parsed.error?.message || parsed.message)) || `HTTP ${res.status}`;
      const code = parsed && typeof parsed === 'object' ? parsed.error?.code ?? (typeof parsed.error === 'string' ? parsed.error : undefined) : undefined;
      throw new PasipotiApiError(res.status, `${method} ${path}: ${msg}`, code, parsed);
    }
    return unwrap<T>(parsed);
  }
}
