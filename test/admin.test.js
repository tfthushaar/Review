import test from 'node:test';
import assert from 'node:assert/strict';
import { useMemoryStore } from '../lib/store.js';
import { presetChips } from '../public/assets/types.js';
import { call, completion, startGroqMock } from './helpers.js';

process.env.ADMIN_USERNAME = 'Admin';
process.env.ADMIN_PASSWORD = 'correct horse';
delete process.env.GROQ_API_KEY;
const { default: handler } = await import('../api/admin.js');
const { hasSession, sessionCookie } = await import('../lib/auth.js');

const store = useMemoryStore([]);
const admin = (body, opts) => call(handler, body, opts);

async function signIn() {
  const res = await admin({ action: 'login', username: 'admin', password: 'correct horse' });
  assert.equal(res.statusCode, 200);
  return res.headers['set-cookie'].split(';')[0];
}

test('sign-in checks username (any case) and password (exact)', async () => {
  assert.deepEqual((await admin({ action: 'session' })).body, { signedIn: false, configured: true });
  assert.equal((await admin({ action: 'login', username: 'Admin', password: 'wrong' })).statusCode, 401);
  assert.equal((await admin({ action: 'login', username: 'someone', password: 'correct horse' })).statusCode, 401);
  assert.equal((await admin({ action: 'login', username: 'Admin', password: 'Correct horse' })).statusCode, 401);
  assert.equal((await admin({ action: 'login' })).statusCode, 401);

  const res = await admin({ action: 'login', username: ' ADMIN ', password: 'correct horse' });
  assert.equal(res.statusCode, 200);
  const cookie = res.headers['set-cookie'];
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/admin', 'Max-Age=43200']) {
    assert.ok(cookie.includes(attr), `cookie needs ${attr}`);
  }
  assert.deepEqual((await admin({ action: 'session' }, { cookie: cookie.split(';')[0] })).body, { signedIn: true, configured: true });
});

test('sessions expire, can’t be forged, and end when the password changes', async () => {
  const cookie = await signIn();
  const req = (c) => ({ headers: { cookie: c } });
  assert.equal(hasSession(req(cookie)), true);
  const [name, value] = cookie.split('=');
  const [exp, sig] = value.split('.');
  assert.equal(hasSession(req(`${name}=${Number(exp) + 999999}.${sig}`)), false, 'changed expiry');
  assert.equal(hasSession(req(`${name}=${exp}.${sig.slice(0, -2)}xx`)), false, 'changed signature');
  assert.equal(hasSession(req(`${name}=garbage`)), false);
  assert.equal(hasSession(req(cookie), Date.now() + 13 * 3600 * 1000), false, 'expired after 12h');
  const old = sessionCookie(Date.now() - 13 * 3600 * 1000).split(';')[0];
  assert.equal(hasSession(req(old)), false);

  process.env.ADMIN_PASSWORD = 'new password';
  assert.equal(hasSession(req(cookie)), false, 'password change signs everyone out');
  process.env.ADMIN_PASSWORD = 'correct horse';
});

test('everything else needs a session; other sites are refused', async () => {
  for (const action of ['list', 'get', 'save', 'delete', 'nonsense']) {
    assert.equal((await admin({ action, id: 'x' })).statusCode, 401, action);
  }
  const cookie = await signIn();
  assert.equal((await admin({ action: 'list' }, { cookie, origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await admin({ action: 'list' }, { cookie, method: 'GET' })).statusCode, 405);
  assert.equal((await admin({ action: 'nonsense' }, { cookie })).statusCode, 400);
});

test('create, list, read, update and delete a stand', async () => {
  const cookie = await signIn();
  const stand = { id: 'glow', name: 'Glow Studio', type: 'salon', placeId: 'ChIJglow', ...presetChips('salon') };

  const created = await admin({ action: 'save', stand, isNew: true }, { cookie });
  assert.equal(created.statusCode, 200, JSON.stringify(created.body));
  assert.equal(created.body.stand.id, 'glow');
  assert.ok(created.body.stand.updatedAt);
  assert.deepEqual(created.body.warnings, []);
  assert.equal(store.get('glow').name, 'Glow Studio');

  const dup = await admin({ action: 'save', stand, isNew: true }, { cookie });
  assert.equal(dup.statusCode, 409);
  assert.match(dup.body.errors[0], /already exists/);

  const list = await admin({ action: 'list' }, { cookie });
  assert.deepEqual(list.body.stands.map((s) => [s.id, s.name, s.type]), [['glow', 'Glow Studio', 'salon']]);

  const got = await admin({ action: 'get', id: 'glow' }, { cookie });
  assert.equal(got.body.stand.chips.length, presetChips('salon').chips.length);
  assert.equal((await admin({ action: 'get', id: 'missing' }, { cookie })).statusCode, 404);
  assert.equal((await admin({ action: 'get', id: '../x' }, { cookie })).statusCode, 400);

  const edited = { ...got.body.stand, name: 'Glow Studio Indiranagar', placeId: '', chips: [...got.body.stand.chips, { label: 'Keratin treatment' }] };
  const updated = await admin({ action: 'save', stand: edited, isNew: false }, { cookie });
  assert.equal(updated.statusCode, 200);
  assert.equal(store.get('glow').name, 'Glow Studio Indiranagar');
  assert.equal(store.get('glow').chips.at(-1).id, 'keratin-treatment');
  assert.match(updated.body.warnings[0], /No Google link/);

  const invalid = await admin({ action: 'save', stand: { ...edited, type: 'spaceship', chips: [] } }, { cookie });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.body.errors.length, 2);

  assert.equal((await admin({ action: 'delete', id: 'glow' }, { cookie })).statusCode, 200);
  assert.equal(store.has('glow'), false);
  assert.deepEqual((await admin({ action: 'list' }, { cookie })).body.stands, []);
});

test('logout clears the cookie; repeated wrong passwords get locked out', async () => {
  const out = await admin({ action: 'logout' });
  assert.match(out.headers['set-cookie'], /Max-Age=0/);
  const codes = [];
  for (let i = 0; i < 10; i += 1) {
    codes.push((await admin({ action: 'login', username: 'Admin', password: 'guess' + i }, { ip: '10.7.7.7' })).statusCode);
  }
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
});

test('saving over a newer version is refused', async () => {
  const cookie = await signIn();
  const stand = { id: 'race', name: 'Race Cafe', type: 'restaurant', placeId: 'ChIJrace', ...presetChips('restaurant') };
  const first = (await admin({ action: 'save', stand, isNew: true }, { cookie })).body.stand;
  // Tab A and tab B both open v1. Tab B saves first.
  await new Promise((r) => setTimeout(r, 5));
  const b = await admin({ action: 'save', stand: { ...first, name: 'Race Cafe (B)' }, baseUpdatedAt: first.updatedAt }, { cookie });
  assert.equal(b.statusCode, 200);
  const a = await admin({ action: 'save', stand: { ...first, name: 'Race Cafe (A)' }, baseUpdatedAt: first.updatedAt }, { cookie });
  assert.equal(a.statusCode, 409);
  assert.equal(a.body.error, 'conflict');
  assert.equal(store.get('race').name, 'Race Cafe (B)', 'the newer save survives');
  await admin({ action: 'delete', id: 'race' }, { cookie });
});

test('a malformed stand blob is skipped, not fatal for the list', async () => {
  const cookie = await signIn();
  store.set('broken', { id: 'broken', chips: 'nope' });
  store.set('ok', { id: 'ok', name: 'Fine', type: 'gym', chips: [{ id: 'a', label: 'A', say: 'a' }] });
  const res = await admin({ action: 'list' }, { cookie });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.stands.map((s) => s.id), ['ok']);
  store.delete('broken');
  store.delete('ok');
});

test('live preview drafts use the unsaved stand, signed in only', async (t) => {
  const unsaved = {
    id: 'not-saved-yet', name: 'Draft Salon', type: 'salon',
    chips: [{ label: 'Bridal makeup', say: 'the bridal makeup was flawless' }], improve: [],
  };
  const body = { action: 'draft', stand: unsaved, feel: 'loved', picks: ['bridal-makeup'], variant: 0 };
  assert.equal((await admin(body)).statusCode, 401, 'needs a session');
  const cookie = await signIn();
  assert.deepEqual((await admin(body, { cookie })).body, { error: 'not_configured' });

  const groq = await startGroqMock(t);
  groq.reply = () => ({ status: 200, body: completion('Loved it. The bridal makeup was flawless.') });
  const res = await admin(body, { cookie });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.text, 'Loved it. The bridal makeup was flawless.');
  const sent = groq.seen[0].body.messages;
  assert.match(sent[0].content, /salon or spa/);
  assert.match(sent.at(-1).content, /- the bridal makeup was flawless/);
  assert.equal(store.has('not-saved-yet'), false, 'drafting never saves');

  assert.equal((await admin({ ...body, picks: ['not-a-chip'] }, { cookie })).statusCode, 400);
  assert.equal(groq.seen.length, 1);
});
