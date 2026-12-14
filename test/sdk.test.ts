import { createHmac } from 'crypto';
import {
  bearerToken,
  clientCredentials,
  createWebhookHandler,
  CrmClient,
  NewsletterClient,
  PartnersClient,
  PasipotiApiError,
  PasipotiAuthError,
  PasipotiClient,
  signStandardWebhook,
  verifyAccountOrgEventSignature,
  verifyAiEventSignature,
  verifyBoardWebhookSignature,
  verifyCrmWebhookSignature,
  verifyLegacySha256Signature,
  verifyPayCallbackSignature,
  verifyPeopleEventSignature,
  verifyWebhook,
  verifyWebhookSignature,
  WebhookVerificationError,
} from '../src';

type Call = { url: string; init: RequestInit };
function fakeFetch(responses: Array<{ status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fn = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift() ?? { status: 200, body: {} };
    return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}
const hdr = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

describe('auth', () => {
  it('client credentials: posts the grant to Keycloak, caches until near expiry, shares in-flight requests', async () => {
    let t = 0;
    const { fn, calls } = fakeFetch([{ status: 200, body: { access_token: 'A', expires_in: 300 } }, { status: 200, body: { access_token: 'B', expires_in: 300 } }]);
    const tok = clientCredentials({ clientId: 'svc', clientSecret: 's3', scope: 'crm:read', fetch: fn, now: () => t });
    expect(await Promise.all([tok(), tok()])).toEqual(['A', 'A']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://auth.pasipoti.com/realms/learnershood/protocol/openid-connect/token');
    expect(String(calls[0].init.body)).toBe('grant_type=client_credentials&client_id=svc&client_secret=s3&scope=crm%3Aread');
    t = 269_000; // still > 30 s before expiry
    expect(await tok()).toBe('A');
    t = 271_000; // inside the refresh skew
    expect(await tok()).toBe('B');
  });

  it('client credentials: surfaces Keycloak errors', async () => {
    const { fn } = fakeFetch([{ status: 401, body: { error: 'unauthorized_client', error_description: 'Invalid client secret' } }]);
    await expect(clientCredentials({ clientId: 'x', clientSecret: 'y', fetch: fn })()).rejects.toThrow(new PasipotiAuthError('Token request failed: Invalid client secret'));
  });

  it('bearerToken accepts a value or a function', async () => {
    expect(await bearerToken('t')()).toBe('t');
    expect(await bearerToken(async () => 'u')()).toBe('u');
  });
});

describe('PartnersClient', () => {
  it('calls partners-api with a bearer token and unwraps { success, data }', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: { success: true, message: 'Success', data: { id: 1, tier: 'silver' } } }, { status: 200, body: { success: true, data: { rows: [], count: 0, pages: 0, page: 2, pageSize: 20 } } }]);
    const c = new PartnersClient({ token: bearerToken('T'), fetch: fn });
    expect(await c.getPartnerProfile()).toEqual({ id: 1, tier: 'silver' });
    expect(calls[0].url).toBe('https://partners-api.pasipoti.com/api/v1/partner/me');
    expect(hdr(calls[0], 'authorization')).toBe('Bearer T');
    await c.listLedger({ page: 2, status: 'paid' });
    expect(calls[1].url).toBe('https://partners-api.pasipoti.com/api/v1/partner/ledger?page=2&status=paid');
    expect(PasipotiClient).toBe(PartnersClient);
  });

  it('uploads one artifact file as raw bytes via PUT with filename + scope', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: { success: true, data: { id: 9 } } }]);
    const c = new PartnersClient({ token: bearerToken('T'), fetch: fn, baseUrl: 'http://localhost:4000/' });
    await c.uploadArtifactFile(3, 9, 'remoteEntry.js', new Uint8Array([1, 2]), 'sampleModule');
    expect(calls[0].init.method).toBe('PUT');
    expect(calls[0].url).toBe('http://localhost:4000/api/v1/isv/packages/3/versions/9/artifact?filename=remoteEntry.js&scope=sampleModule');
    expect(hdr(calls[0], 'content-type')).toBe('application/octet-stream');
  });

  it('throws PasipotiApiError with status and message', async () => {
    const { fn } = fakeFetch([{ status: 404, body: { success: false, message: 'Partner profile not found' } }]);
    const err = await new PartnersClient({ token: bearerToken('T'), fetch: fn }).getPartnerProfile().catch((e) => e);
    expect(err).toBeInstanceOf(PasipotiApiError);
    expect([err.status, err.message]).toEqual([404, 'GET /partner/me: Partner profile not found']);
  });
});

describe('CrmClient + NewsletterClient (X-API-Key)', () => {
  it('lists deals with keyset paging and paginates', async () => {
    const { fn, calls } = fakeFetch([
      { status: 200, body: { status: 'success', data: { items: [{ id: '1' }], nextCursor: 'c1', total: 2 } } },
      { status: 200, body: { status: 'success', data: { items: [{ id: '2' }], nextCursor: null, total: 2 } } },
    ]);
    const crm = new CrmClient({ apiKey: 'K', fetch: fn });
    const ids: string[] = [];
    for await (const d of crm.paginate(crm.listDeals, { status: 'open', limit: 1 })) ids.push((d as { id: string }).id);
    expect(ids).toEqual(['1', '2']);
    expect(calls[0].url).toBe('https://crm-api.pasipoti.com/api/public/v1/deals?limit=1&status=open');
    expect(calls[1].url).toBe('https://crm-api.pasipoti.com/api/public/v1/deals?limit=1&status=open&cursor=c1');
    expect(hdr(calls[0], 'x-api-key')).toBe('K');
    expect(hdr(calls[0], 'authorization')).toBeUndefined();
  });

  it('creates a lead and subscribes to the newsletter with a consent note', async () => {
    const { fn, calls } = fakeFetch([{ status: 201, body: { status: 'success', data: { id: '5', name: 'Ada' } } }, { status: 201, body: { status: 'success', data: { created: true, subscriber: { id: 1, email: 'a@b.co', status: 'subscribed' } } } }]);
    expect(await new CrmClient({ apiKey: 'K', fetch: fn }).createLead({ name: 'Ada', email: 'a@b.co' })).toEqual({ id: '5', name: 'Ada' });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'Ada', email: 'a@b.co' });
    const nl = new NewsletterClient({ apiKey: 'N', fetch: fn });
    expect((await nl.subscribe({ email: 'a@b.co', consentNote: 'Footer form' })).created).toBe(true);
    expect(calls[1].url).toBe('https://contacts-api.pasipoti.com/api/public/v1/newsletter/subscribers');
  });
});

describe('webhooks: standard', () => {
  const VECTOR = { secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', id: 'msg_p5jXN8AQM9LWM0D4loKWxJek', ts: 1614265330, body: '{"test": 2432232314}', sig: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' };

  it('matches the Standard Webhooks test vector', () => {
    expect(signStandardWebhook(VECTOR.secret, VECTOR.id, VECTOR.ts, VECTOR.body)).toBe(VECTOR.sig);
    const ev = verifyWebhook(VECTOR.body, { 'webhook-id': VECTOR.id, 'webhook-timestamp': String(VECTOR.ts), 'webhook-signature': `v1,bogus ${VECTOR.sig}` }, ['whsec_b2xk', VECTOR.secret], { nowSec: VECTOR.ts });
    expect(ev).toEqual({ test: 2432232314 });
    expect(() => verifyWebhook(VECTOR.body, { 'webhook-id': VECTOR.id, 'webhook-timestamp': String(VECTOR.ts), 'webhook-signature': VECTOR.sig }, VECTOR.secret, { nowSec: VECTOR.ts + 1000 })).toThrow(WebhookVerificationError);
  });

  it('dispatches standard events by type', async () => {
    const secret = 'whsec_' + Buffer.from('k'.repeat(32)).toString('base64');
    const body = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', created_at: 'x', org_id: 'o', data: { amount: 5 } });
    const ts = Math.floor(Date.now() / 1000);
    const onPay = jest.fn();
    const handle = createWebhookHandler({ scheme: 'standard', secrets: secret, handlers: { 'payment.succeeded': onPay } });
    await handle(body, { 'webhook-id': 'evt_1', 'webhook-timestamp': String(ts), 'webhook-signature': signStandardWebhook(secret, 'evt_1', ts, body) });
    expect(onPay.mock.calls[0][0].data).toEqual({ amount: 5 });
  });
});

describe('webhooks: legacy schemes reproduce the senders byte for byte', () => {
  const body = '{"partnerId":7}';
  const now = 1_700_000_000;

  it('A: Partners / Newsletter / main API  sha256=<hex(body)>', async () => {
    const sig = `sha256=${createHmac('sha256', 's').update(body).digest('hex')}`; // EventBusService.ts / newsletter WebhookService.ts
    expect(verifyLegacySha256Signature(body, sig, 's')).toBe(true);
    expect(verifyLegacySha256Signature(body + ' ', sig, 's')).toBe(false);
    expect(verifyWebhookSignature(body, sig, 's')).toBe(true);
    const onApproved = jest.fn();
    await createWebhookHandler({ scheme: 'partners-legacy', secret: 's', handlers: { 'partner.approved': onApproved } })(body, { 'X-Pasipoti-Signature': sig, 'X-Pasipoti-Event': 'partner.approved' });
    expect(onApproved).toHaveBeenCalledWith({ partnerId: 7 });
  });

  it('B: CRM  X-Pasipoti-Timestamp + sha256=<hex(ts.body)>', () => {
    const sig = `sha256=${createHmac('sha256', 's').update(`${now}.${body}`).digest('hex')}`; // crm WebhookService.signPayload
    expect(verifyCrmWebhookSignature(body, { 'x-pasipoti-timestamp': String(now), 'x-pasipoti-signature': sig }, 's', { nowSec: now })).toBe(true);
    expect(verifyCrmWebhookSignature(body, { 'x-pasipoti-timestamp': String(now), 'x-pasipoti-signature': sig }, 's', { nowSec: now + 301 })).toBe(false);
  });

  it('C: Board  t=,v1=<hex(t.body)>', () => {
    const sig = `t=${now},v1=${createHmac('sha256', 's').update(`${now}.${body}`).digest('hex')}`; // board WebhookService.sign
    expect(verifyBoardWebhookSignature(body, sig, 's', { nowSec: now })).toBe(true);
    expect(verifyBoardWebhookSignature(body, sig, 'x', { nowSec: now })).toBe(false);
  });

  it('D: Pay callbacks  t=,s=<hex(t#body)>  vs  E: AI events  t=,s=<hex(t.body)>', () => {
    const pay = `t=${now},s=${createHmac('sha256', 'k').update(`${now}#${body}`).digest('hex')}`; // PayCallbackService.signPayCallback
    const ai = `t=${now},s=${createHmac('sha256', 'k').update(`${now}.${body}`).digest('hex')}`; // AiClient.signBody
    expect(verifyPayCallbackSignature(body, pay, 'k', { nowSec: now })).toBe(true);
    expect(verifyAiEventSignature(body, ai, 'k', { nowSec: now })).toBe(true);
    // the two look identical on the wire but are not interchangeable
    expect(verifyPayCallbackSignature(body, ai, 'k', { nowSec: now })).toBe(false);
    expect(verifyAiEventSignature(body, pay, 'k', { nowSec: now })).toBe(false);
  });

  it('F: Account org events  ms timestamp + bare hex(ts.body)   G: People  bare hex(body)', () => {
    const ts = String(now * 1000);
    const org = createHmac('sha256', 'o').update(`${ts}.${body}`).digest('hex'); // OrgEventService.sign
    expect(verifyAccountOrgEventSignature(body, { 'X-Org-Event-Timestamp': ts, 'X-Org-Event-Signature': org }, 'o', { nowMs: now * 1000 })).toBe(true);
    expect(verifyAccountOrgEventSignature(body, { 'X-Org-Event-Timestamp': ts, 'X-Org-Event-Signature': org }, 'o', { nowMs: now * 1000 + 600_000 })).toBe(false);
    const people = createHmac('sha256', 'p').update(body).digest('hex'); // people audit.ts dispatchOutbox
    expect(verifyPeopleEventSignature(body, people, 'p')).toBe(true);
  });
});
