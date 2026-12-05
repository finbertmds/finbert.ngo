/*
 * Private links: crypto core shared by the build (Node, see src/lib/private-links.ts)
 * and the browser (inlined before runtime.js). Plain script, no imports: it only
 * needs Web Crypto (globalThis.crypto.subtle), which Node ≥ 20 and every current
 * browser provide in secure contexts (https:// or localhost).
 *
 * Scheme (payload version 1):
 *   master   = PBKDF2-SHA256(code, salt, iterations) → 256 bits
 *   check    = HKDF-SHA256(master, info = CHECK_INFO) → 256 bits, published
 *   aesKey   = HKDF-SHA256(master, info = KEY_INFO)   → AES-256-GCM key, never published
 *   ct       = AES-GCM(aesKey, random 96-bit IV, AAD = header, JSON table of links)
 *
 * The table maps link ID → { label, description?, href, internal, newTab }.
 *
 * `check` and `aesKey` come from separate HKDF purposes, so the published check
 * value cannot be used as (or turned into) the decryption key. A 4-digit code can
 * still be brute-forced offline from this payload: PBKDF2 only slows guessing.
 */
(function (root) {
  'use strict';

  var VERSION = 1;
  var ALG = 'PBKDF2-SHA256/HKDF-SHA256/AES-256-GCM';
  var CHECK_INFO = 'finbert.ngo private-links v1 check';
  var KEY_INFO = 'finbert.ngo private-links v1 aes-gcm key';
  var DEFAULT_ITERATIONS = 600000;
  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function subtle() {
    var c = root.crypto;
    if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
      var err = new Error('Web Crypto is not available (needs https:// or localhost).');
      err.code = 'no-crypto';
      throw err;
    }
    return c.subtle;
  }

  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }

  function fromHex(hex, expectedLength) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]*$/.test(hex)) throw corrupt('bad hex field');
    var bytes = new Uint8Array(hex.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (expectedLength !== undefined && bytes.length !== expectedLength) throw corrupt('bad field length');
    return bytes;
  }

  function corrupt(detail) {
    var err = new Error('Private link data is damaged or unsupported (' + detail + ').');
    err.code = 'corrupt';
    return err;
  }

  /** Same normalisation on both sides: surrounding spaces are ignored. */
  function normalizeCode(code) {
    return String(code == null ? '' : code).normalize('NFKC').trim();
  }

  function header(p) {
    return 'v' + p.v + '|' + p.alg + '|' + p.iter + '|' + p.salt;
  }

  async function deriveKeys(code, salt, iterations) {
    var s = subtle();
    var pin = await s.importKey('raw', enc.encode(normalizeCode(code)), 'PBKDF2', false, ['deriveBits']);
    var master = await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations }, pin, 256);
    var hkdf = await s.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
    var empty = new Uint8Array(0);
    var check = new Uint8Array(
      await s.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: empty, info: enc.encode(CHECK_INFO) }, hkdf, 256),
    );
    var key = await s.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: empty, info: enc.encode(KEY_INFO) },
      hkdf,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    return { check: check, key: key };
  }

  /** Build ID of a payload: changes whenever salt, code, iterations or ciphertext change. */
  async function payloadId(p) {
    var digest = await subtle().digest('SHA-256', enc.encode([header(p), p.check, p.iv, p.ct].join('|')));
    return toHex(new Uint8Array(digest).slice(0, 16));
  }

  function equalBytes(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  /**
   * Build side. `table` maps link ID → entry (see above). Returns the public payload; the code
   * and key never leave this function.
   */
  async function seal(code, table, options) {
    var c = normalizeCode(code);
    if (!c) throw new Error('Access code is empty.');
    var iterations = (options && options.iterations) || DEFAULT_ITERATIONS;
    var rand = root.crypto;
    subtle();
    var salt = rand.getRandomValues(new Uint8Array(16));
    var iv = rand.getRandomValues(new Uint8Array(12)); // fresh IV for every encryption
    var keys = await deriveKeys(c, salt, iterations);
    var p = { v: VERSION, alg: ALG, iter: iterations, salt: toHex(salt), check: toHex(keys.check), iv: toHex(iv), ct: '' };
    var ct = await subtle().encrypt(
      { name: 'AES-GCM', iv: iv, additionalData: enc.encode(header(p)), tagLength: 128 },
      keys.key,
      enc.encode(JSON.stringify(table)),
    );
    p.ct = toHex(new Uint8Array(ct));
    p.id = await payloadId(p);
    return p;
  }

  function validatePayload(p) {
    if (!p || typeof p !== 'object') throw corrupt('missing payload');
    if (p.v !== VERSION || p.alg !== ALG) throw corrupt('unknown version');
    if (typeof p.iter !== 'number' || !(p.iter >= 10000 && p.iter <= 10000000) || p.iter % 1 !== 0) {
      throw corrupt('bad iteration count');
    }
    return {
      salt: fromHex(p.salt, 16),
      check: fromHex(p.check, 32),
      iv: fromHex(p.iv, 12),
      ct: fromHex(p.ct),
    };
  }

  function validUrl(url) {
    return typeof url === 'string' && (/^https?:\/\//.test(url) || (url.charAt(0) === '/' && url.charAt(1) !== '/'));
  }

  function validTable(table) {
    if (!table || typeof table !== 'object' || Array.isArray(table)) return false;
    var ids = Object.keys(table);
    return ids.length > 0 && ids.every(function (id) {
      var e = table[id];
      return (
        !!e &&
        typeof e === 'object' &&
        typeof e.label === 'string' &&
        (e.description === undefined || typeof e.description === 'string') &&
        validUrl(e.href) &&
        typeof e.internal === 'boolean' &&
        typeof e.newTab === 'boolean'
      );
    });
  }

  /**
   * Browser side. Resolves { ok: true, table } for the right code, { ok: false }
   * for a wrong one, and rejects (err.code 'corrupt' | 'no-crypto') when the
   * payload is damaged or Web Crypto is missing. Only a successful AES-GCM
   * decryption opens anything; the check value alone is never enough.
   */
  async function open(code, p) {
    var c = normalizeCode(code);
    if (!c) return { ok: false, empty: true };
    var f = validatePayload(p);
    if (p.ct.length < 34) throw corrupt('ciphertext too short');
    if ((await payloadId(p)) !== p.id) throw corrupt('payload ID mismatch');
    var keys = await deriveKeys(c, f.salt, p.iter);
    if (!equalBytes(keys.check, f.check)) return { ok: false };
    var plain;
    try {
      plain = await subtle().decrypt(
        { name: 'AES-GCM', iv: f.iv, additionalData: enc.encode(header(p)), tagLength: 128 },
        keys.key,
        f.ct,
      );
    } catch (e) {
      throw corrupt('authentication failed');
    }
    var table;
    try {
      table = JSON.parse(dec.decode(plain));
    } catch (e) {
      throw corrupt('bad table');
    }
    if (!validTable(table)) throw corrupt('bad table');
    return { ok: true, table: table };
  }

  root.PrivateLinksCore = {
    VERSION: VERSION,
    DEFAULT_ITERATIONS: DEFAULT_ITERATIONS,
    seal: seal,
    open: open,
    payloadId: payloadId,
    validTable: validTable,
  };
})(typeof window !== 'undefined' ? window : globalThis);
