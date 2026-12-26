import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../lib/app.js';
import { createAuth } from '../lib/auth.js';
import { parseBrief } from '../lib/ai.js';
import { fetchMail } from '../lib/mail.js';

const message = { subject: 'Real', from: 'Ana', address: 'a@x.com', received: '2026-01-01T00:00:00Z', link: 'https://outlook.com/1', body: 'hi' };
const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'inbox-brief' };

async function start(t, over = {}) {
  const app = createApp({
    auth: {
      begin: async () => ({ url: 'https://login.example/', pending: { state: 's1', verifier: 'v' } }),
      finish: async () => ({ id: 'u1', email: 'a@x.com', name: 'Ana', cache: 'secret' }),
      token: async () => 'tok',
    },
    fetchMail: async () => ({ messages: [message], capped: false }),
    summarize: async (m) => parseBrief('{"overview":"o","items":[{"id":0,"group":"act","summary":"s"}]}', m),
    secret: 'test', secure: false, dailyLimit: 2, ...over,
  });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  return `http://localhost:${server.address().port}`;
}

const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
async function login(base) {
  const a = await fetch(`${base}/auth/login`, { redirect: 'manual' });
  const b = await fetch(`${base}/auth/callback?code=c&state=s1`, { redirect: 'manual', headers: { cookie: cookieOf(a) } });
  assert.equal(b.headers.get('location'), '/');
  assert.notEqual(cookieOf(a), cookieOf(b));
  return cookieOf(b);
}

test('signs in, summarizes, enforces the daily limit, signs out', async (t) => {
  const base = await start(t);
  const cookie = await login(base);
  const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json();
  assert.deepEqual(me.user, { name: 'Ana', email: 'a@x.com' });
  const run = () => fetch(`${base}/api/brief`, { method: 'POST', headers: { ...headers, cookie }, body: '{"days":3}' });
  const first = await run();
  assert.equal(first.status, 200);
  assert.equal((await first.json()).items[0].subject, 'Real');
  assert.equal((await run()).status, 200);
  assert.equal((await run()).status, 429);
  await fetch(`${base}/auth/logout`, { method: 'POST', headers: { ...headers, cookie }, body: '{}' });
  assert.equal((await run()).status, 401);
});

test('rejects a wrong state, signed-out calls and forged requests', async (t) => {
  const base = await start(t);
  const a = await fetch(`${base}/auth/login`, { redirect: 'manual' });
  const b = await fetch(`${base}/auth/callback?code=c&state=bad`, { redirect: 'manual', headers: { cookie: cookieOf(a) } });
  assert.equal(b.headers.get('location'), '/?error=signin');
  assert.equal((await fetch(`${base}/api/brief`, { method: 'POST', headers, body: '{}' })).status, 401);
  const cookie = await login(base);
  assert.equal((await fetch(`${base}/api/brief`, { method: 'POST', headers: { cookie } })).status, 403);
});

test('without keys, sign-in explains itself', async (t) => {
  const base = await start(t, { auth: null });
  const res = await fetch(`${base}/auth/login`, { redirect: 'manual' });
  assert.equal(res.headers.get('location'), '/?error=setup');
});

test('AI output cannot invent or duplicate emails', () => {
  const text = 'Here:\n```json\n{"overview":"o","items":[{"id":0,"group":"x","summary":"s","subject":"Fake","link":"https://evil"},{"id":0,"summary":"again"},{"id":9,"summary":"no"},null]}\n```';
  const { items } = parseBrief(text, [message]);
  assert.equal(items.length, 1);
  assert.equal(items[0].subject, 'Real');
  assert.equal(items[0].link, message.link);
  assert.equal(items[0].group, 'know');
});

test('builds the Outlook query and maps the reply', async () => {
  let url;
  const { messages, capped } = await fetchMail('tok', { days: 1, unreadOnly: true }, async (u) => {
    url = new URL(u);
    return Response.json({ '@odata.nextLink': 'x', value: [{ subject: null, isRead: false, body: { content: 'a\n b' }, webLink: 'https://o' }] });
  });
  assert.match(url.searchParams.get('$filter'), /^receivedDateTime ge .+Z and isRead eq false$/);
  assert.equal(messages[0].subject, '(no subject)');
  assert.equal(messages[0].body, 'a b');
  assert.equal(capped, true);
});

test('Microsoft client can be created', () => {
  assert.ok(createAuth({ clientId: 'id', clientSecret: 's', baseUrl: 'http://localhost' }).begin);
});
