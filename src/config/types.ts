/**
 * Shapes for src/config/portfolio.ts. Edit the config, not this file,
 * unless you are adding a new card type or card size.
 */

/** Icons available in src/components/Icon.astro. */
export type IconName = 'github' | 'arrow-up-right' | 'arrow-right' | 'sun' | 'moon' | 'monitor' | 'lock';

/**
 * Card sizes on the bento grid (desktop columns × rows / tablet columns).
 * Desktop has 12 columns, tablet 6, phones a single column.
 *
 * - `sm`   – 4 × 1 / 3   (three per row)
 * - `md`   – 6 × 1 / 3   (two per row)
 * - `lg`   – 8 × 1 / 6
 * - `tall` – 6 × 2 / 3 × 2 (two `md` cards stack beside it)
 * - `full` – 12 × 1 / 6  (whole row)
 */
export type CardSize = 'sm' | 'md' | 'lg' | 'tall' | 'full';

export interface ProfileConfig {
  name: string;
  role: string;
  /** One or two sentences under the name in the hero. */
  intro: string;
  /** <title> of the page. */
  pageTitle: string;
  /** Meta description used by search engines and link previews. */
  description: string;
  /** Social preview image in /public. */
  ogImage?: string;
}

export interface MascotConfig {
  /** Set to false to hide the mascot; the hero switches to a text-only layout. */
  enabled: boolean;
  /** Path inside /public (e.g. "/assets/mascot/whale.webp") or an absolute URL. */
  src: string;
  /** Describe the image; use "" if it is purely decorative. */
  alt: string;
  /** Intrinsic size of the image file, used to reserve space and avoid layout shift. */
  width: number;
  height: number;
}

export interface LinkDef {
  /** Full name, used as the default card title. */
  label: string;
  /** Short name used in the top menu. Falls back to `label`. */
  shortLabel?: string;
  /**
   * Where the link goes. Each URL is declared once, here.
   * - Another site: an absolute URL, e.g. "https://github.com/finbertmds/".
   * - A page in this project: a path starting with "/", e.g. "/interview/ntq/".
   *   Folders end with "/" so relative files inside them (cards.json) resolve.
   */
  href: string;
  /** Default text for cards that point at this link. */
  description?: string;
  /** Optional icon shown next to the link in buttons. */
  icon?: IconName;
  /**
   * Hidden until the access code is entered: listed only in the `private` card,
   * with label, description and URL encrypted at build time (PRIVATE_LINK_CODE).
   * An internal page in /public also asks for the code when opened directly.
   * Not allowed in the menu, hero, link or list cards. A URL that must stay out
   * of git goes in the private links file (`hrefs`), with `href: ''` here.
   * See README, "Link private".
   */
  private?: boolean;
  /** Open in a new tab. Default: same tab. */
  newTab?: boolean;
}

/** A button that points at a link by ID. */
export interface ActionConfig<Id extends string> {
  link: Id;
  /** Button text. Falls back to the link's `label`. */
  label?: string;
}

/** A short line inside a link card, e.g. one app in the collection. */
export type Highlight = string | { label: string; note?: string };

interface CardBase {
  /** false hides the card without deleting its settings. */
  enabled: boolean;
  size: CardSize;
}

export interface HeroCardConfig<Id extends string> extends CardBase {
  type: 'hero';
  /** Main call to action. */
  cta: ActionConfig<Id>;
  /** Optional second button, e.g. GitHub. */
  secondary?: ActionConfig<Id>;
}

export interface LinkCardConfig<Id extends string> extends CardBase {
  type: 'link';
  link: Id;
  /** Overrides the link's `label`. */
  title?: string;
  /** Overrides the link's `description`. */
  description?: string;
  highlights?: Highlight[];
  /** Gives the card the tinted, larger treatment. */
  featured?: boolean;
}

/** One card holding several links, e.g. smaller tools and pages. */
export interface ListCardConfig<Id extends string> extends CardBase {
  type: 'list';
  title: string;
  description?: string;
  /** Link IDs, in display order. */
  links: Id[];
}

/**
 * Card for every link marked `private: true`. Shows only a button; the links
 * appear after the access code. Not rendered when there are no private links.
 */
export interface PrivateCardConfig extends CardBase {
  type: 'private';
  title: string;
  description?: string;
}

export type CardConfig<Id extends string> =
  | HeroCardConfig<Id>
  | LinkCardConfig<Id>
  | ListCardConfig<Id>
  | PrivateCardConfig;
