/**
 * Everything you normally change on finbert.ngo lives in this file.
 *
 * - Change a URL: edit it once in `links`. Menu, cards and buttons refer to it by ID.
 * - Hide a card: set `enabled: false` on it.
 * - Reorder cards: move entries in `cards`; the array order is the display order.
 * - Resize a card: change `size` (see CardSize in ./types.ts).
 * - Add a link to the "More" card: declare it in `links`, then add its ID to that card's `links`.
 * - Private link: add `private: true` to it; it moves to the "Private" card (see README).
 *
 * `npm run build` type-checks this file and stops with a readable message if
 * an ID, URL or size is wrong.
 */
import type { CardConfig, LinkDef, MascotConfig, ProfileConfig } from './types';

export const profile: ProfileConfig = {
  name: 'Finbert Ngo',
  role: 'Software developer',
  intro:
    'I build small, multilingual apps for web and mobile, and write down what I learn along the way.',
  pageTitle: 'Finbert Ngo',
  description:
    'Finbert Ngo’s apps, developer notes, blog and GitHub, all in one place.',
  ogImage: '/og.jpg',
};

export const mascot: MascotConfig = {
  enabled: true,
  src: '/assets/mascot/whale.webp',
  alt: 'A fluffy blue whale, the site mascot',
  width: 840,
  height: 676,
};

export const links = {
  apps: {
    label: 'My App Collection',
    shortLabel: 'Apps',
    href: 'https://finbertmds.github.io/',
    description:
      'Web and mobile apps I build and maintain, each available in English, Vietnamese and Japanese.',
  },
  devdocs: {
    label: 'Developer Documentation',
    shortLabel: 'DevDocs',
    href: 'https://finbertmds.github.io/devdocs/',
    description:
      'My notes on Ubuntu, Nginx, Git, Docker, CI/CD, design patterns and Magento.',
  },
  blog: {
    label: 'Blog',
    href: 'https://finbertngo.wordpress.com/',
    description:
      'Personal writing in Vietnamese: weekly journals, current events and learning Japanese.',
  },
  github: {
    label: 'GitHub',
    href: 'https://github.com/finbertmds/',
    description: 'Source code for my apps, docs and experiments.',
    icon: 'github',
  },
  examtopics: {
    label: 'ExamTopics Practice',
    shortLabel: 'ExamTopics',
    href: 'https://examtopics.onrender.com/',
    description:
      'Practice IT certification exams with answer review, bookmarked questions and progress tracking. Available in English, Vietnamese and Japanese.',
  },
  ivenglish: {
    label: 'English Irregular Verbs',
    shortLabel: 'Irregular Verbs',
    href: 'https://ivenglish.finbert.ngo/',
    description:
      'Practice English irregular verbs with flashcards, fill-in-the-blank and typing exercises, spaced repetition and Vietnamese explanations.',
  },
  // A page inside this project: the files live in public/interview/ntq/.
  ntq: {
    label: 'NTQ面接フラッシュカード',
    shortLabel: 'NTQ',
    href: '/interview/ntq/',
    description: 'Interview flashcards in Japanese, with Vietnamese notes.',
    // Shown only in the private card, after the access code (PRIVATE_LINK_CODE at build time).
    private: true,
  },
} satisfies Record<string, LinkDef>;

export type LinkId = keyof typeof links;

/** Top menu, left to right. */
export const menu: LinkId[] = ['apps', 'devdocs', 'blog', 'github'];

/** Bento cards, in display order. */
export const cards: CardConfig<LinkId>[] = [
  {
    type: 'hero',
    enabled: true,
    size: 'full',
    cta: { link: 'apps', label: 'Browse my apps' },
    secondary: { link: 'github', label: 'GitHub' },
  },
  {
    type: 'link',
    enabled: true,
    size: 'tall',
    link: 'apps',
    featured: true,
    highlights: [
      { label: 'ExamTopics Practice', note: 'AWS certification practice' },
      { label: 'Sudoku', note: 'Android, iOS and web' },
      { label: 'Sudoku Killer', note: 'Android and iOS' },
    ],
  },
  {
    type: 'link',
    enabled: true,
    size: 'md',
    link: 'devdocs',
  },
  {
    type: 'link',
    enabled: true,
    size: 'md',
    link: 'blog',
  },
  {
    type: 'list',
    enabled: true,
    size: 'full',
    title: 'More',
    links: ['examtopics', 'ivenglish'],
  },
  {
    // Every link with `private: true`, shown after the access code.
    type: 'private',
    enabled: true,
    size: 'full',
    title: 'Private',
    description: 'Links for people who have the access code.',
  },
  {
    type: 'link',
    enabled: false,
    size: 'full',
    link: 'github',
  },
];

export const portfolio = { profile, mascot, links, menu, cards };
