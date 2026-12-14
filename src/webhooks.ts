import { createHmac, timingSafeEqual } from 'crypto';
import type { PartnerEventPayloads, PartnerEventName } from './types/events';

/**
 * Webhook verification.
 *
 * NEW STANDARD (use this): Standard Webhooks (standardwebhooks.com), the scheme every Pasipoti
 * product is moving to — spec in ops/interop/WEBHOOK_STANDARD.md.
 *   headers  webhook-id, webhook-timestamp (unix s), webhook-signature: "v1,<base64>" [space-separated for rotation]
 *   signed   `${webhook-id}.${webhook-timestamp}.${raw body}` with HMAC-SHA256, key = base64-decoded part of `whsec_...`
 *   body     { id, type, created_at, org_id, data }
 *
 * LEGACY schemes still on the wire today, each behind an explicit function so nobody verifies
 * the wrong one by accident. They disappear product by product per the migration table.
 *
 * Always verify the RAW body bytes exactly as received.
 */

// ───────────────────────────── Standard Webhooks ─────────────────────────────

export const DEFAULT_TOLERANCE_SEC = 300;

export interface PasipotiEvent<T = Record<string, unknown>, Type extends string = string> {
  id: string;
  type: Type;
  created_at: string;
  org_id: string | null;
  data: T;
}

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookVerificationError';
  }
}

type HeaderBag = Record<string, string | string[] | undefined> | { get(name: string): string | null };

function readHeader(h: HeaderBag, name: string): string | undefined {
  if (typeof (h as { get?: unknown }).get === 'function') return (h as { get(n: string): string | null }).get(name) ?? undefined;
  const bag = h as Record<string, string | string[] | undefined>;
  const hit = bag[name] ?? Object.entries(bag).find(([k]) => k.toLowerCase() === name)?.[1];
  return Array.isArray(hit) ? hit[0] : hit;
}

const toBuf = (b: string | Uint8Array) => (typeof b === 'string' ? Buffer.from(b, 'utf8') : Buffer.from(b));

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

function standardKey(secret: string): Buffer {
  return secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
}

export function signStandardWebhook(secret: string, id: string, timestampSec: number, body: string | Uint8Array): string {
  return `v1,${createHmac('sha256', standardKey(secret)).update(`${id}.${timestampSec}.`).update(toBuf(body)).digest('base64')}`;
}

/**
 * Verify a Standard Webhooks delivery and return the parsed event. `secrets` may hold several
 * (rotation). Throws WebhookVerificationError. Dedupe on `event.id` (== webhook-id): delivery is
 * at-least-once.
 */
export function verifyWebhook<T = Record<string, unknown>>(
  rawBody: string | Uint8Array,
  headers: HeaderBag,
  secrets: string | string[],
  opts: { toleranceSec?: number; nowSec?: number } = {},
): PasipotiEvent<T> {
  const id = readHeader(headers, 'webhook-id');
  const ts = readHeader(headers, 'webhook-timestamp');
  const sig = readHeader(headers, 'webhook-signature');
  if (!id || !ts || !sig) throw new WebhookVerificationError('Missing webhook-id / webhook-timestamp / webhook-signature');
  if (!/^\d{1,12}$/.test(ts)) throw new WebhookVerificationError('Invalid webhook-timestamp');
  const t = Number(ts);
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC)) throw new WebhookVerificationError('Webhook timestamp outside tolerance');
  const given = sig.split(' ').filter((p) => p.startsWith('v1,')).map((p) => Buffer.from(p.slice(3), 'base64'));
  let ok = false;
  for (const s of (Array.isArray(secrets) ? secrets : [secrets]).filter(Boolean)) {
    const want = Buffer.from(signStandardWebhook(s, id, t, rawBody).slice(3), 'base64');
    for (const g of given) if (safeEqual(g, want)) ok = true;
  }
  if (!ok) throw new WebhookVerificationError('No matching webhook signature');
  try {
    return JSON.parse(toBuf(rawBody).toString('utf8')) as PasipotiEvent<T>;
  } catch {
    throw new WebhookVerificationError('Webhook body is not JSON');
  }
}

// ───────────────────────────── Legacy schemes ─────────────────────────────

const hexHmac = (key: string, data: Buffer) => createHmac('sha256', key).update(data).digest('hex');
const concat = (prefix: string, body: string | Uint8Array) => Buffer.concat([Buffer.from(prefix, 'utf8'), toBuf(body)]);
const fresh = (tsSec: number, toleranceSec: number, nowSec = Math.floor(Date.now() / 1000)) => Math.abs(nowSec - tsSec) <= toleranceSec;

/**
 * LEGACY A — `X-Pasipoti-Signature: sha256=<hex HMAC-SHA256(secret, body)>`, no timestamp (replayable).
 * Sent by: Partners API webhooks (event name in `X-Pasipoti-Event`, body = the event payload only),
 * Newsletter webhooks (body `{ event, occurredAt, data }`), and the main API's EventBus /
 * `X-Lh-Signature` (same format; neither fires today).
 */
export function verifyLegacySha256Signature(rawBody: string | Uint8Array, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader || !secret) return false;
  return safeEqual(Buffer.from(signatureHeader), Buffer.from(`sha256=${hexHmac(secret, toBuf(rawBody))}`));
}

/** LEGACY B — CRM webhooks: `X-Pasipoti-Timestamp: <unix s>`, `X-Pasipoti-Signature: sha256=<hex HMAC(secret, "<ts>.<body>")>`. */
export function verifyCrmWebhookSignature(rawBody: string | Uint8Array, headers: HeaderBag, secret: string, opts: { toleranceSec?: number; nowSec?: number } = {}): boolean {
  const ts = readHeader(headers, 'x-pasipoti-timestamp');
  const sig = readHeader(headers, 'x-pasipoti-signature');
  if (!ts || !sig || !/^\d+$/.test(ts) || !fresh(Number(ts), opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC, opts.nowSec)) return false;
  return safeEqual(Buffer.from(sig), Buffer.from(`sha256=${hexHmac(secret, concat(`${ts}.`, rawBody))}`));
}

/** LEGACY C — Board webhooks: `X-Board-Signature: t=<unix s>,v1=<hex HMAC(secret, "<t>.<body>")>`. */
export function verifyBoardWebhookSignature(rawBody: string | Uint8Array, signatureHeader: string | undefined, secret: string, opts: { toleranceSec?: number; nowSec?: number } = {}): boolean {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signatureHeader ?? '');
  if (!m || !fresh(Number(m[1]), opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC, opts.nowSec)) return false;
  return safeEqual(Buffer.from(m[2]), Buffer.from(hexHmac(secret, concat(`${m[1]}.`, rawBody))));
}

/**
 * LEGACY D — Pay callbacks to publisher products: `pasipoti-signature: t=<unix s>,s=<hex HMAC(key, "<t>#<body>")>`
 * keyed with the publisher's callbackInternalKey (also sent as X-Internal-Key).
 */
export function verifyPayCallbackSignature(rawBody: string | Uint8Array, signatureHeader: string | undefined, key: string, opts: { toleranceSec?: number; nowSec?: number } = {}): boolean {
  const m = /^t=(\d+),s=([0-9a-f]{64})$/.exec(signatureHeader ?? '');
  if (!m || !fresh(Number(m[1]), opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC, opts.nowSec)) return false;
  return safeEqual(Buffer.from(m[2]), Buffer.from(hexHmac(key, concat(`${m[1]}#`, rawBody))));
}

/** LEGACY E — product -> Pasipoti AI events: `pasipoti-signature: t=<unix s>,s=<hex HMAC(secret, "<t>.<body>")>`. */
export function verifyAiEventSignature(rawBody: string | Uint8Array, signatureHeader: string | undefined, secret: string, opts: { toleranceSec?: number; nowSec?: number } = {}): boolean {
  const m = /^t=(\d+),s=([0-9a-f]{64})$/.exec(signatureHeader ?? '');
  if (!m || !fresh(Number(m[1]), opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC, opts.nowSec)) return false;
  return safeEqual(Buffer.from(m[2]), Buffer.from(hexHmac(secret, concat(`${m[1]}.`, rawBody))));
}

/**
 * LEGACY F — Account org events: `X-Org-Event-Timestamp: <unix MILLISECONDS>`,
 * `X-Org-Event-Signature: <hex HMAC(secret, "<ts>.<body>")>` (no prefix). Same check as
 * `@pasipoti/org-access-client` handleEvent.
 */
export function verifyAccountOrgEventSignature(rawBody: string | Uint8Array, headers: HeaderBag, secret: string, opts: { toleranceMs?: number; nowMs?: number } = {}): boolean {
  const ts = readHeader(headers, 'x-org-event-timestamp');
  const sig = readHeader(headers, 'x-org-event-signature');
  if (!ts || !sig || !/^\d+$/.test(ts)) return false;
  if (Math.abs((opts.nowMs ?? Date.now()) - Number(ts)) > (opts.toleranceMs ?? 5 * 60_000)) return false;
  return safeEqual(Buffer.from(sig), Buffer.from(hexHmac(secret, concat(`${ts}.`, rawBody))));
}

/** LEGACY G — People outbox events: `x-people-signature: <hex HMAC(secret, body)>`, `x-people-event-id`. No timestamp. */
export function verifyPeopleEventSignature(rawBody: string | Uint8Array, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader || !secret) return false;
  return safeEqual(Buffer.from(signatureHeader), Buffer.from(hexHmac(secret, toBuf(rawBody))));
}

/** @deprecated use verifyLegacySha256Signature (same scheme, now timing-safe). */
export const verifyWebhookSignature = verifyLegacySha256Signature;

// ───────────────────────────── Handlers ─────────────────────────────

type StandardHandlers = Record<string, (event: PasipotiEvent) => unknown | Promise<unknown>>;
type PartnerHandlers = { [K in PartnerEventName]?: (data: K extends keyof PartnerEventPayloads ? PartnerEventPayloads[K] : Record<string, unknown>) => unknown | Promise<unknown> };

/**
 * Build a receiver that verifies and dispatches by event type.
 *
 *   // New standard
 *   const handle = createWebhookHandler({ scheme: 'standard', secrets: [process.env.WHSEC!], handlers: { 'payment.succeeded': (e) => ... } })
 *   // Partners API today (legacy A; event name comes from X-Pasipoti-Event)
 *   const handle = createWebhookHandler({ scheme: 'partners-legacy', secret, handlers: { 'partner.approved': (d) => ... } })
 *
 *   app.post('/hooks', express.raw({ type: 'application/json' }), async (req, res) => {
 *     try { await handle(req.body, req.headers); res.sendStatus(200) } catch { res.sendStatus(400) }
 *   })
 */
export function createWebhookHandler(
  opts:
    | { scheme: 'standard'; secrets: string | string[]; handlers: StandardHandlers; toleranceSec?: number }
    | { scheme: 'partners-legacy'; secret: string; handlers: PartnerHandlers },
) {
  return async function handle(rawBody: string | Uint8Array, headers: HeaderBag): Promise<void> {
    if (opts.scheme === 'standard') {
      const event = verifyWebhook(rawBody, headers, opts.secrets, { toleranceSec: opts.toleranceSec });
      await opts.handlers[event.type]?.(event);
      return;
    }
    if (!verifyLegacySha256Signature(rawBody, readHeader(headers, 'x-pasipoti-signature'), opts.secret)) {
      throw new WebhookVerificationError('Invalid X-Pasipoti-Signature');
    }
    const name = readHeader(headers, 'x-pasipoti-event') as PartnerEventName | undefined;
    if (!name) throw new WebhookVerificationError('Missing X-Pasipoti-Event');
    const data = JSON.parse(toBuf(rawBody).toString('utf8'));
    await (opts.handlers[name] as ((d: unknown) => unknown) | undefined)?.(data);
  };
}
