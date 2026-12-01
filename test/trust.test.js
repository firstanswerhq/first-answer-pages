/**
 * The paid Verified stamp: fee, phone code, photo ID check.
 * Stripe and Twilio are replaced by fakes; no network is used.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../server/app.js';
import { configFromEnv } from '../server/lib/config.js';
import {
  trustStatus, toE164, planFor, paidThroughAfter, parseFeeCents, formatFee, MAX_ID_ATTEMPTS,
} from '../server/lib/trust.js';
import { createStripePayments, createTwilioPhone, createTrustProviders } from '../server/lib/trust-providers.js';
import { verifiedBadge } from '../server/lib/html.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const NOW = '2026-12-01T18:00:00.000Z';
const dirs = [];
const servers = [];
after(async () => {
  for (const s of servers) await new Promise(r => s.close(r));
  for (const d of dirs) await fs.rm(d, { recursive: true, force: true });
});

const LISTING = { id: 'x', name: 'Ridge Roofing', phone: '(615) 555-0101' };
const full = () => ({
  plan: 'founder', paidAt: NOW, paidThrough: null,
  phone: { number: '+16155550101', at: '2026-12-01T18:05:00.000Z' },
  identity: { ref: 'vs_1', at: '2026-12-01T18:10:00.000Z', name: 'Ridge Roofing' },
});

// ---- pure rules ---------------------------------------------------------

test('phone numbers: only 10-digit US numbers are accepted', () => {
  assert.equal(toE164('(615) 555-0101'), '+16155550101');
  assert.equal(toE164('1-615-555-0101'), '+16155550101');
  assert.equal(toE164('+1 615 555 0101'), '+16155550101');
  assert.equal(toE164('555-0101'), null);
  assert.equal(toE164('(015) 555-0101'), null);
  assert.equal(toE164(''), null);
});

test('fees: founders pay once, everyone else per year', () => {
  const fees = { founderCents: 1900, yearlyCents: 4900 };
  assert.deepEqual(planFor({ number: 3 }, fees), { plan: 'founder', amountCents: 1900 });
  assert.deepEqual(planFor(undefined, fees), { plan: 'yearly', amountCents: 4900 });
  assert.equal(formatFee(1900), '$19');
  assert.equal(formatFee(1950), '$19.50');
  assert.equal(parseFeeCents('2500', 1900), 2500);
  assert.equal(parseFeeCents('free', 1900), 1900);
  assert.equal(parseFeeCents('5', 1900), 1900);
  assert.equal(paidThroughAfter('founder', {}, Date.parse(NOW)), null);
  assert.equal(paidThroughAfter('yearly', {}, Date.parse(NOW)), '2027-12-01T18:00:00.000Z');
  // Renewing early adds a year to the end date, not to today.
  assert.equal(paidThroughAfter('yearly', { paidThrough: '2027-06-01T00:00:00.000Z' }, Date.parse(NOW)), '2028-06-01T00:00:00.000Z');
});

test('the stamp needs all three: fee, phone, photo ID', () => {
  assert.equal(trustStatus(full(), LISTING, NOW).verified, true);
  assert.equal(trustStatus(full(), LISTING, NOW).verifiedAt, '2026-12-01T18:10:00.000Z');
  for (const drop of ['paidAt', 'phone', 'identity']) {
    const r = full(); delete r[drop];
    assert.equal(trustStatus(r, LISTING, NOW).verified, false, `without ${drop}`);
  }
  assert.equal(trustStatus(undefined, LISTING, NOW).verified, false);
});

test('the stamp comes off when the phone or the name changes, or an admin removes it', () => {
  assert.equal(trustStatus(full(), { ...LISTING, phone: '(615) 555-0199' }, NOW).verified, false);
  assert.equal(trustStatus(full(), { ...LISTING, phone: '(615) 555-0199' }, NOW).idOk, true);
  assert.equal(trustStatus(full(), { ...LISTING, name: 'Ridge Roofing and Siding' }, NOW).verified, false);
  assert.equal(trustStatus({ ...full(), removedAt: NOW }, LISTING, NOW).verified, false);
});

test('a yearly plan lapses after its end date; a founder plan never does', () => {
  const yearly = { ...full(), plan: 'yearly', paidThrough: '2027-12-01T18:00:00.000Z' };
  assert.equal(trustStatus(yearly, LISTING, '2027-11-30T00:00:00.000Z').verified, true);
  assert.equal(trustStatus(yearly, LISTING, '2027-12-01T18:00:00.000Z').verified, false);
  assert.equal(trustStatus(full(), LISTING, '2046-01-01T00:00:00.000Z').verified, true);
});

test('badge wording', () => {
  assert.equal(verifiedBadge({ verified: false }), '');
  assert.equal(verifiedBadge(undefined), '');
  assert.match(verifiedBadge({ verified: true }), />Verified</);
  assert.match(verifiedBadge({ verified: true, verifiedAt: '2026-12-01T18:10:00.000Z' }, { detail: true }),
    /Business phone confirmed\. Photo ID checked for the person who manages this listing, Dec 1, 2026\. <a href="\/verified">What this means<\/a>/);
});

// ---- provider clients -----------------------------------------------------

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url: String(url), init });
    const { status = 200, json } = handler(String(url), init);
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  f.calls = calls;
  return f;
}

test('Stripe: the payment page is asked for with the right amount and listing', async () => {
  const f = fakeFetch(() => ({ json: { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' } }));
  const stripe = createStripePayments({ secretKey: 'sk_test_abc', fetch: f });
  assert.equal(stripe.testMode, true);
  const s = await stripe.createCheckout({ listingId: 'ridge', plan: 'founder', amountCents: 1900, description: 'Verification', successUrl: 'https://x/ok', cancelUrl: 'https://x/no' });
  assert.deepEqual(s, { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
  const { url, init } = f.calls[0];
  assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(init.headers.Authorization, 'Bearer sk_test_abc');
  const body = new URLSearchParams(init.body);
  assert.equal(body.get('mode'), 'payment');
  assert.equal(body.get('line_items[0][price_data][unit_amount]'), '1900');
  assert.equal(body.get('line_items[0][price_data][currency]'), 'usd');
  assert.equal(body.get('metadata[listing_id]'), 'ridge');
  assert.equal(body.get('metadata[plan]'), 'founder');
});

test('Stripe: the ID check asks for a matching selfie', async () => {
  const f = fakeFetch(() => ({ json: { id: 'vs_1', url: 'https://verify.stripe.com/start/vs_1' } }));
  const stripe = createStripePayments({ secretKey: 'sk_live_abc', fetch: f });
  assert.equal(stripe.testMode, false);
  await stripe.createIdCheck({ listingId: 'ridge', returnUrl: 'https://x/back' });
  const body = new URLSearchParams(f.calls[0].init.body);
  assert.equal(f.calls[0].url, 'https://api.stripe.com/v1/identity/verification_sessions');
  assert.equal(body.get('type'), 'document');
  assert.equal(body.get('options[document][require_matching_selfie]'), 'true');
});

test('Stripe: a refused call is an error that carries no key or response text', async () => {
  const f = fakeFetch(() => ({ status: 401, json: { error: { message: 'Invalid API Key provided: sk_test_abc' } } }));
  const stripe = createStripePayments({ secretKey: 'sk_test_abc', fetch: f });
  await assert.rejects(() => stripe.getCheckout('cs_1'), err => {
    assert.equal(err.code, 'rejected');
    assert.doesNotMatch(`${err.message} ${JSON.stringify(err)}`, /sk_test|Invalid API/);
    return true;
  });
});

function sign(secret, body, t) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

test('Stripe webhook: only a correctly signed, fresh message is accepted', () => {
  const clock = { now: () => new Date(NOW) };
  const stripe = createStripePayments({ secretKey: 'sk_test_abc', webhookSecret: 'whsec_x', clock });
  const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1' } } });
  const t = Math.floor(Date.parse(NOW) / 1000);
  assert.equal(stripe.parseWebhook(Buffer.from(body), sign('whsec_x', body, t)).type, 'checkout.session.completed');
  assert.throws(() => stripe.parseWebhook(Buffer.from(body), sign('whsec_wrong', body, t)), /bad_signature/);
  assert.throws(() => stripe.parseWebhook(Buffer.from(body.replace('cs_1', 'cs_2')), sign('whsec_x', body, t)), /bad_signature/);
  assert.throws(() => stripe.parseWebhook(Buffer.from(body), sign('whsec_x', body, t - 301)), /bad_signature/);
  assert.throws(() => stripe.parseWebhook(Buffer.from(body), ''), /bad_signature/);
  assert.throws(() => stripe.parseWebhook(Buffer.from(body), `t=${t},v1=zz`), /bad_signature/);
  const off = createStripePayments({ secretKey: 'sk_test_abc' });
  assert.throws(() => off.parseWebhook(Buffer.from(body), sign('', body, t)), /webhook_off/);
});

test('Twilio: sends by text or call, and a wrong or expired code is just "no"', async () => {
  const f = fakeFetch(url => {
    if (url.endsWith('/Verifications')) return { json: { status: 'pending' } };
    return { status: 404, json: { code: 20404 } };
  });
  const tw = createTwilioPhone({ accountSid: 'AC1', authToken: 'tok', serviceSid: 'VA1', fetch: f });
  await tw.send('+16155550101', 'call');
  assert.equal(f.calls[0].url, 'https://verify.twilio.com/v2/Services/VA1/Verifications');
  assert.equal(new URLSearchParams(f.calls[0].init.body).get('Channel'), 'call');
  assert.equal(f.calls[0].init.headers.Authorization, `Basic ${Buffer.from('AC1:tok').toString('base64')}`);
  assert.equal(await tw.check('+16155550101', '123456'), false);
  const ok = createTwilioPhone({ accountSid: 'AC1', authToken: 'tok', serviceSid: 'VA1', fetch: fakeFetch(() => ({ json: { status: 'approved' } })) });
  assert.equal(await ok.check('+16155550101', '123456'), true);
});

test('verification is off unless every key is set', () => {
  const cfg = env => configFromEnv(env, { warn: () => {} });
  assert.equal(createTrustProviders(cfg({})), undefined);
  assert.equal(createTrustProviders(cfg({ STRIPE_SECRET_KEY: 'sk_test_a' })), undefined);
  const on = createTrustProviders(cfg({ STRIPE_SECRET_KEY: 'sk_test_a', TWILIO_ACCOUNT_SID: 'AC', TWILIO_AUTH_TOKEN: 't', TWILIO_VERIFY_SERVICE_SID: 'VA' }));
  assert.equal(on.payments.name, 'stripe');
  assert.equal(on.phone.name, 'twilio');
});

// ---- the whole flow through the site ---------------------------------------

function fakes({ testMode = false } = {}) {
  const state = { checkouts: new Map(), idChecks: new Map(), sent: [], code: '424242', n: 0 };
  return {
    state,
    payments: {
      name: 'fake', testMode, webhookEnabled: true,
      async createCheckout(o) { const id = `cs_${++state.n}`; state.checkouts.set(id, { ...o, paid: false }); return { id, url: `https://pay.example/${id}` }; },
      async getCheckout(id) { const c = state.checkouts.get(id); return { paid: Boolean(c?.paid), open: Boolean(c) && !c.paid && !c.expired, url: `https://pay.example/${id}`, paymentIntent: c?.paid ? `pi_${id}` : undefined, listingId: c?.listingId, plan: c?.plan }; },
      async expireCheckout(id) { const c = state.checkouts.get(id); if (!c || c.paid) return false; c.expired = true; return true; },
      async cancelIdCheck(id) { const c = state.idChecks.get(id); if (!c || c.status !== 'requires_input') return false; c.status = 'canceled'; return true; },
      async createIdCheck(o) { const id = `vs_${++state.n}`; state.idChecks.set(id, { ...o, status: 'requires_input' }); return { id, url: `https://id.example/${id}` }; },
      async getIdCheck(id) { const c = state.idChecks.get(id); return { status: c?.status ?? '', failed: c?.status === 'failed', listingId: c?.listingId }; },
      parseWebhook(raw, header) { if (header !== 'good') throw new Error('bad_signature'); const e = JSON.parse(raw.toString()); return { type: e.type, object: e.data.object }; },
    },
    phone: {
      name: 'fake',
      async send(to, channel) { state.sent.push({ to, channel }); },
      async check(to, code) { return code === state.code; },
    },
  };
}

async function site({ founders = { cap: 500, deadline: '2027-02-01T06:00:00.000Z' }, withTrust = true, testMode = false, phone = '(615) 555-0101' } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-trust-'));
  dirs.push(dir);
  await fs.copyFile(path.join(REPO_DATA, 'categories.json'), path.join(dir, 'categories.json'));
  await fs.writeFile(path.join(dir, 'listings.json'), '[]');
  const draft = {
    id: 'owner-link-1', status: 'pending', missingFields: [], createdAt: NOW,
    fields: { name: 'Ridge Roofing', category: 'roofers', phone, services: ['Roof repair'], serviceArea: 'Greater Nashville', description: 'Roof repair and replacement.', city: 'Nashville', state: 'TN' },
  };
  const cats = JSON.parse(await fs.readFile(path.join(dir, 'categories.json'), 'utf8'));
  if (!cats.some(c => c.slug === 'roofers')) draft.fields.category = cats[0].slug;
  await fs.writeFile(path.join(dir, 'drafts.json'), JSON.stringify([draft]));
  await fs.writeFile(path.join(dir, 'pending.json'), JSON.stringify([{ id: draft.id, draftId: draft.id, submittedAt: NOW, status: 'pending' }]));
  const clock = { at: NOW, now() { return new Date(this.at); } };
  const config = { ...configFromEnv({ ADMIN_TOKEN: 't', BASE_URL: 'http://example.test' }, { warn: () => {} }), demoMode: false, founders };
  const f = fakes({ testMode });
  const app = createApp({ dataDir: dir, config, clock, ...(withTrust ? { trust: { payments: f.payments, phone: f.phone } } : {}) });
  const server = app.listen(0);
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body, headers = {}) => fetch(base + p, {
    method: 'POST', redirect: 'manual', body,
    headers: { ...(body && typeof body === 'string' && !headers['Content-Type'] ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers },
  });
  const get = async p => { const r = await fetch(base + p); return { status: r.status, text: await r.text() }; };
  const approve = await post('/admin/pending/owner-link-1/approve', undefined, { Authorization: 'Bearer t' });
  assert.ok(approve.status < 400);
  const home = await get('/');
  const id = /href="\/listings\/([^"]+)"/.exec(home.text)[1];
  return { app, base, post, get, f, id, clock, dir, reload: () => app.locals.ctx.store.reload(), V: '/rise/drafts/owner-link-1/verify' };
}

test('off: with no keys every verification address is a 404 and nothing mentions it', async () => {
  const s = await site({ withTrust: false });
  assert.equal((await s.get(s.V)).status, 404);
  assert.equal((await s.post(`${s.V}/pay`)).status, 404);
  assert.equal((await s.post('/webhooks/stripe', '{}')).status, 404);
  assert.doesNotMatch((await s.get('/rise/drafts/owner-link-1')).text, /Verified stamp/);
  assert.doesNotMatch((await s.get('/')).text, /\$19|\$49/);
});

test('a founder goes through all three steps and gets the stamp for a one-time $19', async () => {
  const s = await site();
  assert.match((await s.get('/rise/drafts/owner-link-1')).text, /href="\/rise\/drafts\/owner-link-1\/verify">Get the Verified stamp/);
  assert.match((await s.get('/')).text, /Founding Members pay \$19 once, good for the life of the listing\. Everyone else pays \$49 a year, with no automatic renewal\./);

  let page = (await s.get(s.V)).text;
  assert.match(page, /As a Founding Member you pay \$19 once\. The stamp stays for as long as your listing is up/);
  assert.doesNotMatch(page, /Test mode/);
  assert.match(page, /Customers see proof/);
  assert.equal((page.match(/Opens after the fee is paid/g) ?? []).length, 2);

  // Steps 2 and 3 do nothing before the fee is paid.
  await s.post(`${s.V}/phone/send`, 'channel=sms');
  await s.post(`${s.V}/id`);
  assert.equal(s.f.state.sent.length, 0);
  assert.equal(s.f.state.idChecks.size, 0);

  const pay = await s.post(`${s.V}/pay`);
  assert.equal(pay.status, 303);
  assert.equal(pay.headers.get('location'), 'https://pay.example/cs_1');
  const checkout = s.f.state.checkouts.get('cs_1');
  assert.equal(checkout.amountCents, 1900);
  assert.equal(checkout.plan, 'founder');
  assert.equal(checkout.listingId, s.id);
  assert.equal(checkout.successUrl, 'http://example.test/rise/drafts/owner-link-1/verify');

  // Coming back without paying changes nothing.
  assert.match((await s.get(s.V)).text, /Pay \$19/);
  checkout.paid = true;
  page = (await s.get(s.V)).text;
  assert.match(page, /Fee paid\. One time, nothing more to pay\./);
  assert.match(page, /ending in 0101/);

  const sent = await s.post(`${s.V}/phone/send`, 'channel=call');
  assert.equal(sent.headers.get('location'), `${s.V}?note=called`);
  assert.deepEqual(s.f.state.sent, [{ to: '+16155550101', channel: 'call' }]);
  assert.equal((await s.post(`${s.V}/phone/check`, 'code=000000')).headers.get('location'), `${s.V}?note=wrong`);
  assert.equal((await s.post(`${s.V}/phone/check`, 'code=abc')).headers.get('location'), `${s.V}?note=wrong`);
  assert.equal((await s.post(`${s.V}/phone/check`, 'code=424242')).headers.get('location'), s.V);
  assert.match((await s.get(s.V)).text, /The phone number on your listing is confirmed\./);

  const idStart = await s.post(`${s.V}/id`);
  assert.equal(idStart.headers.get('location'), 'https://id.example/vs_2');
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  assert.match((await s.get(s.V)).text, /Ridge Roofing is Verified\./);

  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge-title">Verified<\/span> <span class="verified-badge-note">Business phone confirmed\. Photo ID checked for the person who manages this listing/);
  assert.match((await s.get('/')).text, /verified-badge/);
  assert.match((await s.get('/llms.txt')).text, /Verified: yes \(business phone confirmed; photo ID checked for the person who manages this listing; not proof of ownership or licensing\)/);
  // Nothing private is stored, and the listing JSON and hash are untouched.
  const stored = await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8');
  assert.doesNotMatch(stored, /424242|selfie|license/i);
  assert.doesNotMatch((await s.get(`/api/listings/${s.id}`)).text, /trust|paidAt|identity/i);
  // Years later a founder is still verified.
  s.clock.at = '2036-01-01T00:00:00.000Z';
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
});

test('a later business pays $49 for one year, and the stamp lapses until it renews', async () => {
  const s = await site({ founders: { cap: 0, deadline: '2027-02-01T06:00:00.000Z' } });
  // Judge fixes part 2 item G: contractions.
  assert.match((await s.get(s.V)).text, /Verification is \$49 for one year\. It doesn&#39;t renew by itself and your card isn&#39;t charged again\./);
  await s.post(`${s.V}/pay`);
  const c = s.f.state.checkouts.get('cs_1');
  assert.equal(c.amountCents, 4900);
  assert.equal(c.plan, 'yearly');
  c.paid = true;
  assert.match((await s.get(s.V)).text, /Paid through December 1, 2027\. It won&#39;t renew by itself\. Come back to this page to pay for another year\./);
  assert.equal((await s.post(`${s.V}/pay`)).headers.get('location'), s.V, 'no second charge while the year is fresh');
  await s.post(`${s.V}/phone/check`, 'code=424242');
  await s.post(`${s.V}/id`);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  await s.get(s.V);
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);

  s.clock.at = '2027-12-02T00:00:00.000Z';
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  const page = (await s.get(s.V)).text;
  assert.match(page, /Your year ended on December 1, 2027\. The stamp is off your listing\./);
  assert.match(page, /Pay \$49/);
  assert.match(page, /Photo ID and selfie matched\./, 'no second ID check to renew');
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_3').paid = true;
  await s.get(s.V);
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
});

test('webhook: a signed Stripe message marks payment and ID even if the owner never comes back', async () => {
  const s = await site();
  const send = (type, object, sig = 'good') => s.post('/webhooks/stripe', JSON.stringify({ type, data: { object } }), { 'Stripe-Signature': sig, 'Content-Type': 'application/json' });
  const paid = { id: 'cs_hook', payment_status: 'paid', metadata: { listing_id: s.id, plan: 'founder' } };
  assert.equal((await send('checkout.session.completed', paid, 'forged')).status, 400);
  assert.match((await s.get(s.V)).text, /Pay \$19/);
  assert.equal((await send('checkout.session.completed', { ...paid, payment_status: 'unpaid' })).status, 200);
  assert.match((await s.get(s.V)).text, /Pay \$19/);
  assert.equal((await send('checkout.session.completed', paid)).status, 200);
  assert.equal((await send('checkout.session.completed', paid)).status, 200); // sent twice: counted once
  assert.match((await s.get(s.V)).text, /Fee paid\./);
  // An ID result for a check this listing never started is ignored.
  assert.equal((await send('identity.verification_session.verified', { id: 'vs_stranger', metadata: { listing_id: s.id } })).status, 200);
  assert.doesNotMatch((await s.get(s.V)).text, /Photo ID and selfie matched\./);
  const start = await s.post(`${s.V}/id`);
  const vs = start.headers.get('location').split('/').pop();
  assert.equal((await send('identity.verification_session.verified', { id: vs, metadata: { listing_id: 'no-such-listing' } })).status, 200);
  assert.equal((await send('identity.verification_session.verified', { id: vs, metadata: { listing_id: s.id } })).status, 200);
  assert.match((await s.get(s.V)).text, /Photo ID and selfie matched\./);
  const record = JSON.parse(await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8'))[s.id];
  assert.deepEqual(record.payments, ['cs_hook']);
});

test('limits: three codes an hour, and three failed photo ID tries per payment', async () => {
  const s = await site();
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  for (let i = 0; i < 3; i += 1) assert.equal((await s.post(`${s.V}/phone/send`, 'channel=sms')).headers.get('location'), `${s.V}?note=sent`);
  assert.equal((await s.post(`${s.V}/phone/send`, 'channel=sms')).headers.get('location'), `${s.V}?note=slow`);
  assert.equal(s.f.state.sent.length, 3);

  // Backing out of the ID page does not use up a try.
  assert.equal((await s.post(`${s.V}/id`)).status, 303);
  assert.match((await s.get(s.V)).text, /You get 3 tries\./);
  // While Stripe is still checking, there is no button to start another.
  const first = [...s.f.state.idChecks.keys()].at(-1);
  s.f.state.idChecks.get(first).status = 'processing';
  assert.match((await s.get(s.V)).text, /Stripe is checking your ID/);
  assert.equal((await s.post(`${s.V}/id`)).headers.get('location'), s.V);
  // Three finished checks that did not pass, then it is locked.
  s.f.state.idChecks.get(first).status = 'failed';
  assert.match((await s.get(s.V)).text, /That check didn&#39;t pass\. .* Tries left: 2\./);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await s.post(`${s.V}/id`)).status, 303);
    s.f.state.idChecks.get([...s.f.state.idChecks.keys()].at(-1)).status = 'failed';
    await s.get(s.V);
  }
  assert.match((await s.get(s.V)).text, /didn&#39;t pass after 3 tries/);
  const before = s.f.state.idChecks.size;
  assert.equal((await s.post(`${s.V}/id`)).headers.get('location'), s.V);
  assert.equal(s.f.state.idChecks.size, before);
});

test('a yearly plan can be renewed in its last 30 days, and the new year starts when the old one ends', async () => {
  const s = await site({ founders: { cap: 0, deadline: '2027-02-01T06:00:00.000Z' } });
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  s.clock.at = '2027-11-15T18:00:00.000Z';
  assert.match((await s.get(s.V)).text, /Pay \$49 for another year/);
  assert.equal((await s.post(`${s.V}/pay`)).status, 303);
  s.f.state.checkouts.get('cs_2').paid = true;
  assert.match((await s.get(s.V)).text, /Paid through December 1, 2028\./);
});

test('test mode is a practice run: every step works but no stamp is shown, and it is wiped on a live key', async () => {
  const s = await site({ testMode: true });
  assert.match((await s.get(s.V)).text, /Test mode\. This is a practice run/);
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  await s.post(`${s.V}/phone/check`, 'code=424242');
  await s.post(`${s.V}/id`);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  assert.match((await s.get(s.V)).text, /Practice run complete/);
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  assert.doesNotMatch((await s.get('/llms.txt')).text, /Verified: yes/);
  assert.equal(JSON.parse(await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8'))[s.id].test, true);
  // The same data folder on a live key: the practice results are gone and the owner starts fresh.
  const config = { ...configFromEnv({ ADMIN_TOKEN: 't', BASE_URL: 'http://example.test' }, { warn: () => {} }), demoMode: false };
  const live = fakes();
  const app = createApp({ dataDir: s.dir, config, clock: s.clock, trust: { payments: live.payments, phone: live.phone } });
  const server = app.listen(0);
  servers.push(server);
  const page = await (await fetch(`http://127.0.0.1:${server.address().port}${s.V}`)).text();
  assert.match(page, /<button type="submit">Pay \$19<\/button>/);
  assert.equal(JSON.parse(await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8'))[s.id].test, undefined);
});

test('a test key cannot touch results earned on a live key', async () => {
  const s = await site();
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  const config = { ...configFromEnv({ ADMIN_TOKEN: 't', BASE_URL: 'http://example.test' }, { warn: () => {} }), demoMode: false };
  const practice = fakes({ testMode: true });
  const app = createApp({ dataDir: s.dir, config, clock: s.clock, trust: { payments: practice.payments, phone: practice.phone } });
  const server = app.listen(0);
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', redirect: 'manual', body, headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} });
  await post(`${s.V}/phone/check`, 'code=424242');
  await post(`${s.V}/id`);
  assert.equal(practice.state.idChecks.size, 0);
  const record = JSON.parse(await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8'))[s.id];
  assert.equal(record.phone, undefined);
  assert.equal(record.test, undefined);
});

test('a listing whose phone cannot be checked is told before paying, and cannot pay', async () => {
  const s = await site({ phone: '(015) 555-0101' });
  const page = (await s.get(s.V)).text;
  assert.match(page, /We can only check 10-digit US phone numbers, and the number on your listing isn&#39;t one\./);
  assert.doesNotMatch(page, /<button type="submit">Pay/);
  assert.equal((await s.post(`${s.V}/pay`)).headers.get('location'), s.V);
  assert.equal(s.f.state.checkouts.size, 0);
});

test('the public page says what Verified means, and the privacy page covers it', async () => {
  const s = await site();
  const info = await s.get('/verified');
  assert.equal(info.status, 200);
  assert.match(info.text, /It&#39;s not a license check, a background check, or a promise about the quality/);
  assert.match(info.text, /\$19 once for Founding Members, \$49 a year for everyone else, with no automatic renewal/);
  assert.match((await s.get('/privacy')).text, /We store only the results: paid or not, phone confirmed, ID passed, the dates, and Stripe's reference numbers\./);
  const off = await site({ withTrust: false });
  assert.equal((await off.get('/verified')).status, 404);
  assert.doesNotMatch((await off.get('/privacy')).text, /Verified stamp/);
});

test('a repeated ID message from Stripe cannot put the stamp back after the business name changes', async () => {
  const s = await site();
  const send = (type, object) => s.post('/webhooks/stripe', JSON.stringify({ type, data: { object } }), { 'Stripe-Signature': 'good', 'Content-Type': 'application/json' });
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  await s.post(`${s.V}/phone/check`, 'code=424242');
  const vs = (await s.post(`${s.V}/id`)).headers.get('location').split('/').pop();
  await send('identity.verification_session.verified', { id: vs, metadata: { listing_id: s.id } });
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  // The name on the listing changes (a hand edit of the published file).
  const file = path.join(s.dir, 'published.json');
  const published = JSON.parse(await fs.readFile(file, 'utf8'));
  published[0].name = 'Ridge Roofing and Siding';
  await fs.writeFile(file, JSON.stringify(published));
  s.reload();
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  await send('identity.verification_session.verified', { id: vs, metadata: { listing_id: s.id } });
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
});

test('only one payment page is ever open: clicking Pay again goes back to the same one', async () => {
  const s = await site({ founders: { cap: 0, deadline: '2027-02-01T06:00:00.000Z' } });
  const first = await s.post(`${s.V}/pay`);
  const again = await s.post(`${s.V}/pay`);
  assert.equal(again.headers.get('location'), first.headers.get('location'));
  const burst = await Promise.all(Array.from({ length: 6 }, () => s.post(`${s.V}/pay`)));
  assert.deepEqual([...new Set(burst.map(r => r.headers.get('location')))], [first.headers.get('location')]);
  assert.equal(s.f.state.checkouts.size, 1);
});

test('only one photo ID check is ever live: starting again cancels the unfinished one', async () => {
  const s = await site();
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  await Promise.all(Array.from({ length: 8 }, () => s.post(`${s.V}/id`)));
  const live = [...s.f.state.idChecks.values()].filter(c => c.status === 'requires_input');
  assert.equal(live.length, 1, 'every earlier check was canceled');
  assert.ok(s.f.state.idChecks.size <= 6, 'starts are capped per hour');
  // A check that is already being looked at cannot be replaced.
  live[0].status = 'processing';
  const size = s.f.state.idChecks.size;
  s.clock.at = '2026-12-01T20:00:00.000Z';
  await s.post(`${s.V}/id`);
  assert.equal(s.f.state.idChecks.size, size);
});

test('yearly refunds: a refunded year ends today, and a refunded renewal leaves the first year running', async () => {
  const s = await site({ founders: { cap: 0, deadline: '2027-02-01T06:00:00.000Z' } });
  const send = (type, object) => s.post('/webhooks/stripe', JSON.stringify({ type, data: { object } }), { 'Stripe-Signature': 'good', 'Content-Type': 'application/json' });
  const record = async () => JSON.parse(await fs.readFile(path.join(s.dir, 'trust.json'), 'utf8'))[s.id];
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  s.clock.at = '2027-02-01T18:00:00.000Z';
  await send('charge.refunded', { id: 'ch_1', refunded: true, payment_intent: 'pi_cs_1' });
  const page = (await s.get(s.V)).text;
  assert.match(page, /Your last payment was refunded or disputed/);
  assert.doesNotMatch(page, /Your year ended on/);
  s.clock.at = '2027-03-01T18:00:00.000Z';
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_2').paid = true;
  await s.get(s.V);
  assert.equal((await record()).paidThrough, '2028-03-01T18:00:00.000Z', 'one year from the new payment, not two');
  // Renew in the last 30 days, then refund the renewal: the first year still stands.
  s.clock.at = '2028-02-15T18:00:00.000Z';
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_3').paid = true;
  await s.get(s.V);
  assert.equal((await record()).paidThrough, '2029-03-01T18:00:00.000Z');
  await send('charge.refunded', { id: 'ch_3', refunded: true, payment_intent: 'pi_cs_3' });
  assert.equal((await record()).paidThrough, '2028-03-01T18:00:00.000Z');
  assert.match((await s.get(s.V)).text, /Paid through March 1, 2028\./);
});

test('a price change closes the old payment page before a new one opens', async () => {
  const s = await site({ founders: { cap: 0, deadline: '2027-02-01T06:00:00.000Z' } });
  await s.post(`${s.V}/pay`);
  // The router read its fees at start-up, so change the stored price to force a mismatch.
  const file = path.join(s.dir, 'trust.json');
  const map = JSON.parse(await fs.readFile(file, 'utf8'));
  map[s.id].pendingCheckout.amountCents = 5900;
  await fs.writeFile(file, JSON.stringify(map));
  s.reload();
  const second = await s.post(`${s.V}/pay`);
  assert.equal(second.headers.get('location'), 'https://pay.example/cs_2');
  assert.equal(s.f.state.checkouts.get('cs_1').expired, true);
});

test('a refund or a dispute takes the stamp off until the owner pays again', async () => {
  const s = await site();
  const send = (type, object) => s.post('/webhooks/stripe', JSON.stringify({ type, data: { object } }), { 'Stripe-Signature': 'good', 'Content-Type': 'application/json' });
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  await s.post(`${s.V}/phone/check`, 'code=424242');
  await s.post(`${s.V}/id`);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  await s.get(s.V);
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  await send('charge.refunded', { id: 'ch_1', refunded: false, payment_intent: 'pi_cs_1' }); // partial refund: no change
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  await send('charge.dispute.created', { id: 'dp_1', payment_intent: 'pi_someone_else' });
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  await send('charge.refunded', { id: 'ch_1', refunded: true, payment_intent: 'pi_cs_1' });
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  const page = (await s.get(s.V)).text;
  assert.match(page, /Your last payment was refunded or disputed/);
  assert.match(page, /Photo ID and selfie matched\./, 'checks already passed are kept');
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_3').paid = true;
  await s.get(s.V);
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
});

test('the real signature check guards the webhook address', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-hook-'));
  dirs.push(dir);
  await fs.copyFile(path.join(REPO_DATA, 'categories.json'), path.join(dir, 'categories.json'));
  await fs.writeFile(path.join(dir, 'listings.json'), '[]');
  const clock = { now: () => new Date(NOW) };
  const payments = createStripePayments({ secretKey: 'sk_live_x', webhookSecret: 'whsec_real', clock, fetch: fakeFetch(() => ({ json: {} })) });
  const config = { ...configFromEnv({ ADMIN_TOKEN: 't' }, { warn: () => {} }), demoMode: false };
  const app = createApp({ dataDir: dir, config, clock, trust: { payments, phone: { name: 'none' } } });
  const server = app.listen(0);
  servers.push(server);
  const url = `http://127.0.0.1:${server.address().port}/webhooks/stripe`;
  const body = JSON.stringify({ type: 'charge.refunded', data: { object: { id: 'ch_1', refunded: true, payment_intent: 'pi_none' } } });
  const t = Math.floor(Date.parse(NOW) / 1000);
  const post = (payload, sig) => fetch(url, { method: 'POST', body: payload, headers: { 'Stripe-Signature': sig, 'Content-Type': 'application/json; charset=utf-8' } });
  assert.equal((await post(body, sign('whsec_real', body, t))).status, 200);
  assert.equal((await post(body, `${sign('whsec_other', body, t)},v1=${sign('whsec_real', body, t).split('v1=')[1]}`)).status, 200, 'any matching v1 is enough');
  assert.equal((await post(body.replace('ch_1', 'ch_2'), sign('whsec_real', body, t))).status, 400);
  assert.equal((await post(body, sign('whsec_other', body, t))).status, 400);
  assert.equal((await post(body, '')).status, 400);
});

test('verified businesses are listed first in their category', async () => {
  const s = await site();
  // A second, unverified business that would normally sort first.
  const file = path.join(s.dir, 'published.json');
  const published = JSON.parse(await fs.readFile(file, 'utf8'));
  published.unshift({ ...published[0], id: 'aaa-roofing', name: 'AAA Roofing', phone: '(615) 555-0177' });
  await fs.writeFile(file, JSON.stringify(published));
  s.reload();
  const order = async () => [...(await s.get('/')).text.matchAll(/<a href="\/listings\/[^"]+">([^<]+)<\/a><\/strong>/g)].map(m => m[1]);
  assert.deepEqual(await order(), ['AAA Roofing', 'Ridge Roofing']);
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  const page = (await s.get(s.V)).text;
  assert.match(page, /You&#39;re listed first\./);
  await s.post(`${s.V}/phone/check`, 'code=424242');
  await s.post(`${s.V}/id`);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  await s.get(s.V);
  assert.deepEqual(await order(), ['Ridge Roofing', 'AAA Roofing']);
});

test('the payment step promises a refund if we cannot verify the owner', async () => {
  const s = await site();
  assert.match((await s.get(s.V)).text, /If we can&#39;t verify you, contact us through the <a href="\/about">About page<\/a> and we&#39;ll refund the fee\./);
});

test('a wrong private link gets nothing', async () => {
  const s = await site();
  assert.equal((await s.get('/rise/drafts/not-a-real-link/verify')).status, 404);
  assert.equal((await s.post('/rise/drafts/not-a-real-link/verify/pay')).status, 404);
  assert.equal(s.f.state.checkouts.size, 0);
});

test('admin can see the state and take the stamp off', async () => {
  const s = await site();
  await s.post(`${s.V}/pay`);
  s.f.state.checkouts.get('cs_1').paid = true;
  await s.get(s.V);
  await s.post(`${s.V}/phone/check`, 'code=424242');
  await s.post(`${s.V}/id`);
  s.f.state.idChecks.get('vs_2').status = 'verified';
  await s.get(s.V);
  const admin = await fetch(`${s.base}/admin/pending`, { headers: { Authorization: 'Bearer t', Accept: 'text/html' } });
  const html = await admin.text();
  assert.match(html, /Verified stamp: showing/);
  assert.match(html, /Founding Member No\. 1/);
  assert.equal((await s.post(`/admin/listings/${s.id}/unverify`)).status >= 400, true, 'needs the admin token');
  const off = await s.post(`/admin/listings/${s.id}/unverify`, undefined, { Authorization: 'Bearer t' });
  assert.ok(off.status < 400);
  assert.doesNotMatch((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
  assert.match((await s.get(s.V)).text, /has been turned off/);
  const adminAfter = await (await fetch(`${s.base}/admin/pending`, { headers: { Authorization: 'Bearer t', Accept: 'text/html' } })).text();
  assert.match(adminAfter, /Turn verification back on/);
  const on = await s.post(`/admin/listings/${s.id}/reverify`, undefined, { Authorization: 'Bearer t' });
  assert.ok(on.status < 400);
  assert.match((await s.get(`/listings/${s.id}`)).text, /verified-badge/);
});
