// Small checks for the private-links crypto core and page gating.
// Run: npm run test:private-links   (uses a throwaway code, not the real one)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { gatePage, pageLang } from '../src/private-links/html.mjs';

runInThisContext(readFileSync(new URL('../src/private-links/core.js', import.meta.url), 'utf8'));
const Core = globalThis.PrivateLinksCore;

const CODE = '0000-test';
const TABLE = {
  ntq: { label: 'Secret label', description: 'Secret note', href: '/interview/ntq/', internal: true, newTab: false },
  fixture: { label: 'Fixture', href: 'https://example.com/hidden/path', internal: false, newTab: true },
};
const ITER = 100000;

const flipHex = (hex, at = 0) => hex.slice(0, at) + ((parseInt(hex[at], 16) ^ 1).toString(16)) + hex.slice(at + 1);

test('right code decrypts the table', async () => {
  const p = await Core.seal(CODE, TABLE, { iterations: ITER });
  const r = await Core.open(CODE, p);
  assert.equal(r.ok, true);
  assert.deepEqual(r.table, TABLE);
  // Spaces around the code are ignored on both sides.
  assert.equal((await Core.open(`  ${CODE} `, p)).ok, true);
});

test('payload holds no plain URL or code', async () => {
  const p = await Core.seal(CODE, TABLE, { iterations: ITER });
  const json = JSON.stringify(p);
  for (const needle of [CODE, 'interview', 'example.com', 'hidden', 'Secret', 'Fixture']) assert.ok(!json.includes(needle), needle);
});

test('every seal uses a fresh salt and IV', async () => {
  const a = await Core.seal(CODE, TABLE, { iterations: ITER });
  const b = await Core.seal(CODE, TABLE, { iterations: ITER });
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
  assert.notEqual(a.id, b.id, 'a rebuild changes the payload ID, so old sessions are dropped');
});

test('table validation rejects bad entries', () => {
  assert.equal(Core.validTable(TABLE), true);
  assert.equal(Core.validTable({}), false);
  assert.equal(Core.validTable({ a: '/x/' }), false);
  assert.equal(Core.validTable({ a: { ...TABLE.ntq, href: 'javascript:alert(1)' } }), false);
  assert.equal(Core.validTable({ a: { ...TABLE.ntq, href: '//evil.example/' } }), false);
});

test('wrong and empty codes do not open', async () => {
  const p = await Core.seal(CODE, TABLE, { iterations: ITER });
  assert.deepEqual(await Core.open('1234', p), { ok: false });
  assert.equal((await Core.open('', p)).ok, false);
  assert.equal((await Core.open('   ', p)).ok, false);
});

test('a payload built with another code rejects the old code', async () => {
  const p = await Core.seal('9876', TABLE, { iterations: ITER });
  assert.equal((await Core.open(CODE, p)).ok, false);
  assert.equal((await Core.open('9876', p)).ok, true);
});

test('tampered ciphertext, IV, salt, iterations or ID are rejected', async () => {
  const p = await Core.seal(CODE, TABLE, { iterations: ITER });
  const withId = async (q) => ({ ...q, id: await Core.payloadId(q) });

  // Field changed but ID recomputed: AES-GCM authentication (or the check) must fail.
  for (const field of ['ct', 'iv']) {
    const q = await withId({ ...p, [field]: flipHex(p[field], 4) });
    await assert.rejects(Core.open(CODE, q), (e) => e.code === 'corrupt', field);
  }
  // Salt or iteration change: different keys, so the check value no longer matches.
  assert.equal((await Core.open(CODE, await withId({ ...p, salt: flipHex(p.salt) }))).ok, false);
  assert.equal((await Core.open(CODE, await withId({ ...p, iter: ITER + 1 }))).ok, false);
  // Check value swapped for another build's: the right code is refused, nothing decrypts.
  const other = await Core.seal('other', TABLE, { iterations: ITER });
  assert.equal((await Core.open(CODE, await withId({ ...p, check: other.check }))).ok, false);
  // Field changed without a matching ID.
  await assert.rejects(Core.open(CODE, { ...p, ct: flipHex(p.ct, 10) }), (e) => e.code === 'corrupt');
  // Malformed fields.
  await assert.rejects(Core.open(CODE, { ...p, iv: 'zz' }), (e) => e.code === 'corrupt');
  await assert.rejects(Core.open(CODE, { ...p, v: 2 }), (e) => e.code === 'corrupt');
  await assert.rejects(Core.open(CODE, null), (e) => e.code === 'corrupt');
});

test('the published check value is not the AES key', async () => {
  const p = await Core.seal(CODE, TABLE, { iterations: ITER });
  const subtle = globalThis.crypto.subtle;
  const fake = await subtle.importKey('raw', Buffer.from(p.check, 'hex'), 'AES-GCM', false, ['decrypt']);
  const ad = new TextEncoder().encode(`v${p.v}|${p.alg}|${p.iter}|${p.salt}`);
  await assert.rejects(
    subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(p.iv, 'hex'), additionalData: ad }, fake, Buffer.from(p.ct, 'hex')),
  );
});

test('gatePage marks the page, adds the gate and the lock screen', () => {
  const src = '<!doctype html><html><head><meta name="private-links-lang" content="vi"><title>x</title></head><body><div id="app">secret app</div></body></html>';
  const data = { payload: null, publicLinks: {} };
  assert.equal(pageLang(src), 'vi');
  const out = gatePage(src, { id: 'ntq', lang: 'vi', data });
  assert.match(out, /<html data-private-page="ntq" data-private-lang="vi">/);
  assert.ok(out.indexOf('id="private-links-data"') < out.indexOf('<body>'));
  assert.ok(out.indexOf('class="pl-locked"') < out.indexOf('id="app"'));
  assert.throws(() => gatePage(out, { id: 'ntq', lang: 'vi', data }), /already gated/);
  assert.throws(() => gatePage(src, { id: 'bad id"', lang: 'vi', data }));
});

test('gate JSON cannot close its <script> tag', () => {
  const data = { payload: null, publicLinks: { x: { href: 'https://e.com/</script><b>', newTab: false } } };
  const out = gatePage('<html><head></head><body></body></html>', { id: 'x', lang: 'en', data });
  const json = out.split('id="private-links-data">')[1].split('</script>')[0];
  assert.deepEqual(JSON.parse(json), data);
});
