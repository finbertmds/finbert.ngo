/**
 * Turns src/config/portfolio.ts into render-ready data and checks it at build
 * time, so a typo in an ID, URL or size fails `npm run build` with a clear message
 * instead of shipping a broken link.
 *
 * Private links (`private: true`) never resolve to render data: menu, hero,
 * link and list cards refuse them, and the `private` card only gets a count.
 * Their label, description and URL are handed to src/lib/private-links.ts,
 * which encrypts them; the browser shows them after the access code.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { cards, links, mascot, menu, profile } from '../config/portfolio';
import type { ActionConfig, CardSize, Highlight, IconName, LinkDef } from '../config/types';

const CARD_SIZES: readonly CardSize[] = ['sm', 'md', 'lg', 'tall', 'full'];

interface ResolvedLinkBase {
  id: string;
  label: string;
  shortLabel: string;
  description?: string;
  icon?: IconName;
  /** Open in a new tab instead of the current one. */
  newTab: boolean;
}

export interface PublicResolvedLink extends ResolvedLinkBase {
  private: false;
  href: string;
  /** True for paths inside this site, e.g. "/interview/ntq/". */
  internal: boolean;
  /** Host and path without protocol, e.g. "finbertmds.github.io/devdocs". */
  display: string;
}

/** Only public links reach components. */
export type ResolvedLink = PublicResolvedLink;

/** Build-only view of a private link. Never pass this to a component. */
export interface PrivateLinkTarget {
  id: string;
  label: string;
  description?: string;
  href: string;
  internal: boolean;
  /** Decoded pathname for internal links, e.g. "/interview/ntq/". */
  pathname?: string;
  newTab: boolean;
}

export interface ResolvedAction {
  link: ResolvedLink;
  label: string;
}

export interface ResolvedHeroCard {
  type: 'hero';
  key: string;
  size: CardSize;
  cta: ResolvedAction;
  secondary?: ResolvedAction;
}

export interface ResolvedLinkCard {
  type: 'link';
  key: string;
  size: CardSize;
  link: ResolvedLink;
  title: string;
  description?: string;
  highlights: { label: string; note?: string }[];
  featured: boolean;
}

export interface ResolvedListCard {
  type: 'list';
  key: string;
  size: CardSize;
  title: string;
  description?: string;
  links: ResolvedLink[];
}

/** Card holding the private links; they are only filled in after the access code. */
export interface ResolvedPrivateCard {
  type: 'private';
  key: string;
  size: CardSize;
  title: string;
  description?: string;
}

export type ResolvedCard = ResolvedHeroCard | ResolvedLinkCard | ResolvedListCard | ResolvedPrivateCard;

export interface ResolvedMascot {
  src: string;
  alt: string;
  width: number;
  height: number;
}

function fail(message: string): never {
  throw new Error(`[portfolio config] ${message}`);
}

/** Origin used to validate and display internal paths (astro.config.mjs `site`). */
const SITE_ORIGIN = import.meta.env.SITE ?? 'https://finbert.ngo';

/**
 * Internal paths: folders must end in "/" (apps such as NTQ load files relative
 * to their folder), and the target should exist in /public or src/pages.
 */
function checkInternalPath(id: string, pathname: string, isPrivate: boolean) {
  const shown = isPrivate ? '(private path)' : `"${pathname}"`;
  const last = pathname.split('/').pop() ?? '';
  if (last !== '' && !last.includes('.')) {
    fail(`links.${id}.href ${shown} points to a folder; end it with "/".`);
  }

  const rel = decodeURIComponent(pathname).replace(/^\//, '');
  const root = process.cwd();
  const candidates = rel.endsWith('/') || rel === ''
    ? [
        join(root, 'public', rel, 'index.html'),
        join(root, 'src/pages', rel, 'index.astro'),
        join(root, 'src/pages', `${rel.replace(/\/$/, '')}.astro`),
      ]
    : [join(root, 'public', rel), join(root, 'src/pages', rel)];
  if (!candidates.some((file) => existsSync(file))) {
    console.warn(
      `[portfolio config] links.${id}.href ${shown} has no matching file in /public or src/pages; ` +
        `make sure it is deployed another way.`,
    );
  }
}

/**
 * Optional build-only file for private links that must not be committed
 * (default: private-links.local.json in the project root, or PRIVATE_LINKS_FILE).
 *
 * {
 *   "hrefs": { "<config link id>": "https://secret.example/" },
 *   "links": { "<new id>": { "label": "…", "href": "…", "private": true } }
 * }
 *
 * `hrefs` replaces the URL of a link declared in src/config/portfolio.ts;
 * `links` adds links. Private ones appear in the private card.
 */
interface PrivateLinksFile {
  hrefs?: Record<string, string>;
  links?: Record<string, LinkDef>;
}

function loadPrivateLinksFile(): PrivateLinksFile {
  const fromEnv = process.env.PRIVATE_LINKS_FILE?.trim();
  const file = fromEnv
    ? isAbsolute(fromEnv) ? fromEnv : join(process.cwd(), fromEnv)
    : join(process.cwd(), 'private-links.local.json');
  if (!existsSync(file)) {
    if (fromEnv) fail(`PRIVATE_LINKS_FILE points to a file that does not exist.`);
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    fail(`the private links file is not valid JSON.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(`the private links file must hold a JSON object.`);
  return parsed as PrivateLinksFile;
}

const privateFile = loadPrivateLinksFile();
const extraLinks = privateFile.links ?? {};

function mergedLinkDefs(): Record<string, LinkDef> {
  const defs: Record<string, LinkDef> = { ...links };
  for (const [id, href] of Object.entries(privateFile.hrefs ?? {})) {
    const def = defs[id];
    if (!def) fail(`the private links file sets hrefs.${id}, but no link "${id}" is declared.`);
    if (!def.private) fail(`the private links file sets hrefs.${id}; mark links.${id} as private: true first.`);
    if (typeof href !== 'string') fail(`hrefs.${id} in the private links file must be a string.`);
    defs[id] = { ...def, href };
  }
  for (const [id, def] of Object.entries(extraLinks)) {
    if (defs[id]) fail(`the private links file adds links.${id}, which is already declared.`);
    if (!def || typeof def.label !== 'string' || typeof def.href !== 'string') {
      fail(`links.${id} in the private links file needs a label and an href.`);
    }
    defs[id] = def;
  }
  return defs;
}

const privateTargets = new Map<string, PrivateLinkTarget>();

function resolveLinks(defs: Record<string, LinkDef>): Map<string, ResolvedLink> {
  const byId = new Map<string, ResolvedLink>();
  const byHref = new Map<string, string>();

  for (const [id, def] of Object.entries(defs)) {
    const isPrivate = def.private === true;
    // Never echo a private URL in build output.
    const shown = isPrivate ? '(private URL)' : `"${def.href}"`;
    if (isPrivate && !def.href) {
      fail(`links.${id} is private but has no href; set it in the private links file (hrefs.${id}).`);
    }
    const internal = def.href.startsWith('/') && !def.href.startsWith('//');
    let url: URL;
    try {
      url = new URL(def.href, internal ? SITE_ORIGIN : undefined);
    } catch {
      fail(`links.${id}.href must be an absolute URL or a path starting with "/", got ${shown}.`);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      fail(`links.${id}.href must start with https://, http:// or "/", got ${shown}.`);
    }
    if (internal) checkInternalPath(id, url.pathname, isPrivate);

    const key = url.href.replace(/\/$/, '');
    const duplicateOf = byHref.get(key);
    if (duplicateOf) {
      fail(
        `links.${id} and links.${duplicateOf} share the URL ${shown}. ` +
          `Declare each URL once and point to it by ID.`,
      );
    }
    byHref.set(key, id);

    // Internal links stay relative, so they work on the dev server and in production.
    const href = internal ? `${url.pathname}${url.search}${url.hash}` : url.href;
    const base: ResolvedLinkBase = {
      id,
      label: def.label,
      shortLabel: def.shortLabel ?? def.label,
      description: def.description,
      icon: def.icon,
      newTab: def.newTab === true,
    };
    if (isPrivate) {
      privateTargets.set(id, {
        id,
        label: def.label,
        description: def.description,
        href,
        internal,
        pathname: internal ? decodeURIComponent(url.pathname) : undefined,
        newTab: base.newTab,
      });
    } else {
      const path = url.pathname.replace(/\/$/, '');
      byId.set(id, { ...base, private: false, href, internal, display: `${url.host}${path}` });
    }
  }
  return byId;
}

const linkMap = resolveLinks(mergedLinkDefs());
const PRIVATE_HINT = 'Private links are listed only in the `private` card (after the access code).';

function getLink(id: string, where: string): ResolvedLink {
  const link = linkMap.get(id);
  if (!link && privateTargets.has(id)) fail(`${where} points to private link "${id}". ${PRIVATE_HINT}`);
  if (!link) {
    fail(`${where} points to unknown link "${id}". Known links: ${[...linkMap.keys()].join(', ')}.`);
  }
  return link;
}

function resolveAction(action: ActionConfig<string>, where: string): ResolvedAction {
  const link = getLink(action.link, `${where}.link`);
  return { link, label: action.label ?? link.label };
}

function normalizeHighlight(item: Highlight): { label: string; note?: string } {
  return typeof item === 'string' ? { label: item } : item;
}

function resolveCards(): ResolvedCard[] {
  const resolved: ResolvedCard[] = [];
  let heroCount = 0;
  let privateCount = 0;

  cards.forEach((card, index) => {
    const where = `cards[${index}]`;
    if (!CARD_SIZES.includes(card.size)) {
      fail(`${where}.size is "${card.size}". Use one of: ${CARD_SIZES.join(', ')}.`);
    }
    if (!card.enabled) return;

    const key = `${card.type}-${index}`;
    switch (card.type) {
      case 'hero': {
        heroCount += 1;
        if (heroCount > 1) fail(`${where} is a second enabled hero card. Keep only one hero enabled.`);
        resolved.push({
          type: 'hero',
          key,
          size: card.size,
          cta: resolveAction(card.cta, `${where}.cta`),
          secondary: card.secondary ? resolveAction(card.secondary, `${where}.secondary`) : undefined,
        });
        break;
      }
      case 'link': {
        const link = getLink(card.link, `${where}.link`);
        resolved.push({
          type: 'link',
          key,
          size: card.size,
          link,
          title: card.title ?? link.label,
          description: card.description ?? link.description,
          highlights: (card.highlights ?? []).map(normalizeHighlight),
          featured: card.featured ?? false,
        });
        break;
      }
      case 'list': {
        if (card.links.length === 0) fail(`${where}.links is empty. Add at least one link ID or set enabled: false.`);
        resolved.push({
          type: 'list',
          key,
          size: card.size,
          title: card.title,
          description: card.description,
          links: card.links.map((id, i) => getLink(id, `${where}.links[${i}]`)),
        });
        break;
      }
      case 'private': {
        privateCount += 1;
        if (privateCount > 1) fail(`${where} is a second enabled private card. Keep only one.`);
        // Rendered only when there is something to unlock.
        if (privateTargets.size === 0) break;
        resolved.push({ type: 'private', key, size: card.size, title: card.title, description: card.description });
        break;
      }
      default: {
        const unknown: { type?: unknown } = card;
        fail(`${where}.type "${String(unknown.type)}" is not a known card type (hero, link, list, private).`);
      }
    }
  });

  if (privateTargets.size > 0 && privateCount === 0) {
    fail(`${privateTargets.size} link(s) are private but no private card is enabled. ` +
      `Add { type: 'private', enabled: true, size: 'full', title: '…' } to cards.`);
  }
  return resolved;
}

function resolveMascot(): ResolvedMascot | undefined {
  if (!mascot.enabled || !mascot.src.trim()) return undefined;

  // Local files must exist in /public; a missing file hides the mascot instead of
  // shipping a broken image. Remote images are checked in the browser (see HeroCard).
  if (mascot.src.startsWith('/')) {
    const file = join(process.cwd(), 'public', mascot.src);
    if (!existsSync(file)) {
      console.warn(`[portfolio config] mascot.src "${mascot.src}" was not found in /public; the hero renders without it.`);
      return undefined;
    }
  }
  return { src: mascot.src, alt: mascot.alt, width: mascot.width, height: mascot.height };
}

export const site = {
  profile,
  mascot: resolveMascot(),
  menu: menu.map((id, i) => getLink(id, `menu[${i}]`)),
  cards: resolveCards(),
};

/** Build-only: plain URLs of private links, for src/lib/private-links.ts. */
export function getPrivateLinkTargets(): PrivateLinkTarget[] {
  return [...privateTargets.values()];
}

/** Public links rendered as buttons need their URL in the click table. */
export function getPublicLinkTable(): Record<string, { href: string; newTab: boolean }> {
  const table: Record<string, { href: string; newTab: boolean }> = {};
  for (const link of linkMap.values()) {
    table[link.id] = { href: link.href, newTab: link.newTab };
  }
  return table;
}
