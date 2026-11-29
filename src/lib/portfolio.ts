/**
 * Turns src/config/portfolio.ts into render-ready data and checks it at build
 * time, so a typo in an ID, URL or size fails `npm run build` with a clear message
 * instead of shipping a broken link.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cards, links, mascot, menu, profile } from '../config/portfolio';
import type { ActionConfig, CardSize, Highlight, IconName, LinkDef } from '../config/types';

const CARD_SIZES: readonly CardSize[] = ['sm', 'md', 'lg', 'tall', 'full'];

export interface ResolvedLink {
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  /** True for paths inside this site, e.g. "/interview/ntq/". */
  internal: boolean;
  /** Host and path without protocol, e.g. "finbertmds.github.io/devdocs". */
  display: string;
  description?: string;
  icon?: IconName;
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

export type ResolvedCard = ResolvedHeroCard | ResolvedLinkCard | ResolvedListCard;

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
function checkInternalPath(id: string, pathname: string) {
  const last = pathname.split('/').pop() ?? '';
  if (last !== '' && !last.includes('.')) {
    fail(`links.${id}.href "${pathname}" points to a folder; end it with "/" ("${pathname}/").`);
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
      `[portfolio config] links.${id}.href "${pathname}" has no matching file in /public or src/pages; ` +
        `make sure it is deployed another way.`,
    );
  }
}

function resolveLinks(defs: Record<string, LinkDef>): Map<string, ResolvedLink> {
  const byId = new Map<string, ResolvedLink>();
  const byHref = new Map<string, string>();

  for (const [id, def] of Object.entries(defs)) {
    const internal = def.href.startsWith('/') && !def.href.startsWith('//');
    let url: URL;
    try {
      url = new URL(def.href, internal ? SITE_ORIGIN : undefined);
    } catch {
      fail(`links.${id}.href must be an absolute URL or a path starting with "/", got "${def.href}".`);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      fail(`links.${id}.href must start with https://, http:// or "/", got "${def.href}".`);
    }
    if (internal) checkInternalPath(id, url.pathname);

    const key = url.href.replace(/\/$/, '');
    const duplicateOf = byHref.get(key);
    if (duplicateOf) {
      fail(
        `links.${id} and links.${duplicateOf} share the URL "${def.href}". ` +
          `Declare each URL once and point to it by ID.`,
      );
    }
    byHref.set(key, id);

    const path = url.pathname.replace(/\/$/, '');
    byId.set(id, {
      id,
      label: def.label,
      shortLabel: def.shortLabel ?? def.label,
      // Internal links stay relative, so they work on the dev server and in production.
      href: internal ? `${url.pathname}${url.search}${url.hash}` : url.href,
      internal,
      display: `${url.host}${path}`,
      description: def.description,
      icon: def.icon,
    });
  }
  return byId;
}

const linkMap = resolveLinks(links);

function getLink(id: string, where: string): ResolvedLink {
  const link = linkMap.get(id);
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
      default: {
        const unknown: { type?: unknown } = card;
        fail(`${where}.type "${String(unknown.type)}" is not a known card type (hero, link, list).`);
      }
    }
  });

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
