/**
 * Build-only: encrypts the private links (label, description, URL, tab policy)
 * for the browser. The page itself names none of them.
 *
 * The access code comes from the PRIVATE_LINK_CODE environment variable (never a
 * PUBLIC_ variable, never a fallback in source). Only the encrypted payload
 * reaches the page; the code, the derived key and the plain URLs stay in this
 * Node process. See src/private-links/core.js for the scheme.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';
import { getPrivateLinkTargets, getPublicLinkTable } from './portfolio';

export interface PrivateLinksPayload {
  v: number;
  alg: string;
  iter: number;
  salt: string;
  check: string;
  iv: string;
  ct: string;
  id: string;
}

/** What every page that uses the gate gets: JSON-safe, no secrets. */
export interface PrivateLinksPageData {
  /** Encrypted private links; null when there are none. */
  payload: PrivateLinksPayload | null;
  /** Public links rendered as buttons: ID → URL. */
  publicLinks: Record<string, { href: string; newTab: boolean }>;
}

/** One decrypted entry, as the browser sees it after the access code. */
export interface PrivateLinkEntry {
  label: string;
  description?: string;
  href: string;
  internal: boolean;
  newTab: boolean;
}

export interface PrivateLinksBuild {
  data: PrivateLinksPageData;
  /** Static pages in /public that must show the code prompt, e.g. { id: 'ntq', dir: 'interview/ntq' }. */
  gatedPages: { id: string; dir: string }[];
}

interface Core {
  seal(code: string, table: Record<string, PrivateLinkEntry>, options?: { iterations?: number }): Promise<PrivateLinksPayload>;
  DEFAULT_ITERATIONS: number;
}

const root = process.cwd();
const CORE_FILE = join(root, 'src/private-links/core.js');

function loadCore(): Core {
  const g = globalThis as { PrivateLinksCore?: Core };
  if (!g.PrivateLinksCore) runInThisContext(readFileSync(CORE_FILE, 'utf8'), { filename: CORE_FILE });
  if (!g.PrivateLinksCore) throw new Error('[private links] could not load src/private-links/core.js');
  return g.PrivateLinksCore;
}

function fail(message: string): never {
  throw new Error(`[private links] ${message}`);
}

function readIterations(core: Core): number {
  const raw = process.env.PRIVATE_LINK_ITERATIONS?.trim();
  if (!raw) return core.DEFAULT_ITERATIONS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 100000 || n > 5000000) {
    fail('PRIVATE_LINK_ITERATIONS must be a whole number between 100000 and 5000000.');
  }
  return n;
}

/** Every private internal link must be a static page in /public, so the page itself can ask for the code. */
function gatedPagesFor(targets: ReturnType<typeof getPrivateLinkTargets>): PrivateLinksBuild['gatedPages'] {
  const pages: PrivateLinksBuild['gatedPages'] = [];
  for (const t of targets) {
    if (!t.internal || !t.pathname) continue;
    const dir = t.pathname.replace(/^\/+|\/+$/g, '');
    if (!t.pathname.endsWith('/') || !dir || !existsSync(join(root, 'public', dir, 'index.html'))) {
      fail(
        `links.${t.id} is private and internal, but its page is not a folder with index.html in /public. ` +
          `Only static pages in /public can ask for the code themselves.`,
      );
    }
    pages.push({ id: t.id, dir });
  }
  return pages;
}

type Cache = { key: string; value: Promise<PrivateLinksBuild> };
const CACHE = Symbol.for('finbert.ngo/private-links-build');

/**
 * One payload per process and configuration: the home page, the dev server and
 * the post-build step for /public pages must share the same salt and IV, or a
 * session unlocked on one page would not match the other.
 */
export function getPrivateLinksBuild(): Promise<PrivateLinksBuild> {
  const targets = getPrivateLinkTargets();
  const publicLinks = getPublicLinkTable();
  const code = process.env.PRIVATE_LINK_CODE ?? '';
  const core = loadCore();
  const iterations = readIterations(core);

  const key = createHash('sha256')
    .update(JSON.stringify([code, iterations, targets, publicLinks]))
    .digest('hex');
  const g = globalThis as { [CACHE]?: Cache };
  const cached = g[CACHE];
  if (cached && cached.key === key) return cached.value;

  const value = (async (): Promise<PrivateLinksBuild> => {
    const gatedPages = gatedPagesFor(targets);
    if (targets.length === 0) return { data: { payload: null, publicLinks }, gatedPages };
    if (!code.trim()) {
      fail(
        `${targets.length} link(s) are private but PRIVATE_LINK_CODE is not set. ` +
          `Set it in the build environment (see README, "Link private"); the build will not publish private URLs in plain text.`,
      );
    }
    const table: Record<string, PrivateLinkEntry> = {};
    for (const t of targets) {
      table[t.id] = { label: t.label, description: t.description, href: t.href, internal: t.internal, newTab: t.newTab };
    }
    const payload = await core.seal(code, table, { iterations });
    // Count only: the code, key and URLs are never logged.
    console.info(`[private links] encrypted ${targets.length} private link(s).`);
    return { data: { payload, publicLinks }, gatedPages };
  })();
  g[CACHE] = { key, value };
  return value;
}
