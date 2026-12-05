/**
 * Private links: the HTML that goes into a page. Shared by BaseLayout.astro
 * (portfolio pages) and integration.mjs (static pages in /public such as NTQ),
 * so both get the same styles, runtime and payload.
 *
 * Everything here is inline: no extra request, no source map, and the payload
 * JSON is the only build-specific part.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'src/private-links');
const read = (name) => readFileSync(join(DIR, name), 'utf8');

/** `<script type="application/json">` body: `<` escaped so it cannot close the tag. */
export function serializeData(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** Styles, payload and runtime for <head>. Payload first: the runtime reads it synchronously. */
export function gateHead(data) {
  return [
    `<style data-private-links>${read('gate.css')}</style>`,
    `<script type="application/json" id="private-links-data">${serializeData(data)}</script>`,
    `<script data-private-links>${read('core.js')}\n${read('runtime.js')}</script>`,
  ].join('\n');
}

const LOCKED_TEXT = {
  en: {
    title: 'Private page',
    message: 'This page needs the access code.',
    noscript: 'Turn on JavaScript to enter the access code.',
    retry: 'Enter code',
    home: 'Back to portfolio',
  },
  vi: {
    title: 'Trang riêng tư',
    message: 'Trang này cần mã truy cập.',
    noscript: 'Hãy bật JavaScript để nhập mã truy cập.',
    retry: 'Nhập mã',
    home: 'Về portfolio',
  },
};

/** Lock screen shown (by CSS alone) until the page is unlocked. */
export function lockedMarkup(lang) {
  const t = LOCKED_TEXT[lang] ?? LOCKED_TEXT.en;
  return `<div class="pl-locked" id="pl-locked">
  <div class="pl-locked__card">
    <svg class="pl-locked__icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
    <h1>${t.title}</h1>
    <p id="pl-locked-msg" aria-live="polite">${t.message}</p>
    <noscript><p>${t.noscript}</p></noscript>
    <div class="pl-actions">
      <button type="button" class="pl-btn pl-btn--primary" id="pl-retry" hidden>${t.retry}</button>
      <a class="pl-btn" href="/">${t.home}</a>
    </div>
  </div>
</div>`;
}

/**
 * Gate a static page: mark <html>, put the gate at the top of <head> and the
 * lock screen at the top of <body>. The page's own script must wait for
 * window.PrivateLinks.pageReady (see public/interview/ntq/index.html).
 */
export function gatePage(source, { id, lang, data }) {
  if (/data-private-page=/.test(source)) throw new Error(`[private links] page "${id}" is already gated.`);
  const htmlTag = /<html\b[^>]*>/i;
  const headTag = /<head\b[^>]*>/i;
  const bodyTag = /<body\b[^>]*>/i;
  if (!htmlTag.test(source) || !headTag.test(source) || !bodyTag.test(source)) {
    throw new Error(`[private links] page "${id}" needs <html>, <head> and <body> tags to be gated.`);
  }
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('[private links] page id must be letters, digits, "-" or "_".');
  if (!LOCKED_TEXT[lang]) throw new Error(`[private links] unsupported language "${lang}".`);
  return source
    .replace(htmlTag, (tag) => `${tag.slice(0, -1)} data-private-page="${id}" data-private-lang="${lang}">`)
    .replace(headTag, (tag) => `${tag}\n${gateHead(data)}\n`)
    .replace(bodyTag, (tag) => `${tag}\n${lockedMarkup(lang)}\n`);
}

/** Prompt language of a static page: <meta name="private-links-lang" content="vi">, default English. */
export function pageLang(source) {
  const m = /<meta\s+name=["']?private-links-lang["']?\s+content=["']?([a-z-]+)/i.exec(source);
  const lang = m ? m[1].toLowerCase().slice(0, 2) : 'en';
  return LOCKED_TEXT[lang] ? lang : 'en';
}
