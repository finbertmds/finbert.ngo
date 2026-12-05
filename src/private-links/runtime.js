/*
 * Private links: browser runtime. Inlined after core.js and the JSON element
 * #private-links-data (see src/lib/private-links.ts).
 *
 * - Buttons with data-link-id open their link on click (Enter and Space work
 *   natively), honouring the link's same-tab/new-tab setting.
 * - The private card ([data-private-card]) shows only a button. Its click asks
 *   for the access code; the right code decrypts the private links (label,
 *   description, URL) and the card lists them as buttons.
 * - A page whose <html> has data-private-page="<id>" stays locked (CSS in
 *   gate.css) until this tab holds a decrypted table pointing at that page.
 * - The decrypted table lives in sessionStorage, tagged with the payload ID, so a
 *   reload or another private page in the same tab does not ask again. The code
 *   itself is never stored. A new build (new salt/IV, or a new code) gets a new
 *   payload ID, so older sessions are discarded.
 *
 * window.PrivateLinks = { open(id, { newTab }), reveal(), pageReady } — pageReady resolves
 * only when a private page is unlocked; it never resolves otherwise.
 */
(function () {
  'use strict';

  var Core = window.PrivateLinksCore;
  var html = document.documentElement;
  var SESSION_KEY = 'finbert.ngo:private-links';
  var pageId = html.getAttribute('data-private-page');
  var lang = html.getAttribute('data-private-lang') === 'vi' ? 'vi' : 'en';

  var TEXT = {
    en: {
      title: 'Access code required',
      descLink: 'This link is private. Enter the access code to open it.',
      descReveal: 'Enter the access code to show the private links.',
      descPage: 'This page is private. Enter the access code to continue.',
      label: 'Access code',
      unlock: 'Unlock',
      checking: 'Checking…',
      cancel: 'Cancel',
      home: 'Back to portfolio',
      hint: 'You only need to enter it once in this tab.',
      empty: 'Enter the access code.',
      wrong: 'That code is not correct. Try again.',
      corrupt: 'The private link data is damaged. Reload the page; if it keeps happening, the site needs a new build.',
      noCrypto: 'This browser cannot check the code here (secure connection with Web Crypto required).',
      missing: 'This private link is not available in this build.',
      mismatch: 'The code was accepted, but it does not unlock this page.',
      blockedTitle: 'Unlocked',
      blockedDesc: 'Your browser blocked the new tab. Open the link with the button below.',
      openLink: 'Open link',
      close: 'Close',
      lockedCancelled: 'This page needs the access code.',
    },
    vi: {
      title: 'Cần mã truy cập',
      descLink: 'Link này ở chế độ riêng tư. Nhập mã truy cập để mở.',
      descReveal: 'Nhập mã truy cập để hiện các link riêng tư.',
      descPage: 'Trang này ở chế độ riêng tư. Nhập mã truy cập để tiếp tục.',
      label: 'Mã truy cập',
      unlock: 'Mở khóa',
      checking: 'Đang kiểm tra…',
      cancel: 'Hủy',
      home: 'Về portfolio',
      hint: 'Chỉ cần nhập một lần trong tab này.',
      empty: 'Hãy nhập mã truy cập.',
      wrong: 'Mã không đúng. Hãy thử lại.',
      corrupt: 'Dữ liệu link riêng tư bị lỗi. Hãy tải lại trang; nếu vẫn lỗi, website cần build lại.',
      noCrypto: 'Trình duyệt không kiểm tra được mã ở đây (cần kết nối bảo mật có Web Crypto).',
      missing: 'Link riêng tư này không có trong bản build hiện tại.',
      mismatch: 'Mã đúng nhưng không mở được trang này.',
      blockedTitle: 'Đã mở khóa',
      blockedDesc: 'Trình duyệt đã chặn tab mới. Bấm nút bên dưới để mở link.',
      openLink: 'Mở link',
      close: 'Đóng',
      lockedCancelled: 'Trang này cần mã truy cập.',
    },
  }[lang];

  var data = null;
  try {
    var dataEl = document.getElementById('private-links-data');
    data = dataEl ? JSON.parse(dataEl.textContent) : null;
  } catch (e) {
    data = null;
  }
  if (!data || typeof data !== 'object') data = { payload: null, publicLinks: {} };
  var publicLinks = data.publicLinks && typeof data.publicLinks === 'object' ? data.publicLinks : {};

  // ---------- session (this tab only) ----------

  function dropSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  /** The decrypted links for this build, or null. Stale or malformed entries are removed. */
  function readSession() {
    var raw = null;
    try {
      raw = sessionStorage.getItem(SESSION_KEY);
    } catch (e) {
      return null;
    }
    if (!raw) return null;
    try {
      var s = JSON.parse(raw);
      if (
        Core &&
        data.payload &&
        s &&
        s.v === data.payload.id &&
        Core.validTable(s.links)
      ) {
        return s.links;
      }
    } catch (e) {}
    dropSession();
    return null;
  }

  function saveSession(links) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ v: data.payload.id, links: links }));
    } catch (e) {}
  }

  // ---------- dialog ----------

  var ui = null;
  var lastFocus = null;

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
    if (text) node.textContent = text;
    return node;
  }

  function buildDialog() {
    var dialog = el('dialog', { class: 'pl-dialog', 'aria-labelledby': 'pl-title', 'aria-describedby': 'pl-desc' });
    var form = el('form', { class: 'pl-form', method: 'dialog', novalidate: '' });
    var title = el('h2', { class: 'pl-title', id: 'pl-title' }, TEXT.title);
    var desc = el('p', { class: 'pl-desc', id: 'pl-desc' });
    var label = el('label', { class: 'pl-label', for: 'pl-code' }, TEXT.label);
    var input = el('input', {
      class: 'pl-input',
      id: 'pl-code',
      name: 'code',
      type: 'password',
      inputmode: 'numeric',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      enterkeyhint: 'go',
      'aria-describedby': 'pl-error pl-hint',
    });
    label.appendChild(input);
    var error = el('p', { class: 'pl-error', id: 'pl-error', role: 'alert', 'aria-live': 'assertive' });
    var hint = el('p', { class: 'pl-hint', id: 'pl-hint' }, TEXT.hint);
    var actions = el('div', { class: 'pl-actions' });
    var home = el('a', { class: 'pl-btn', href: '/', hidden: '' }, TEXT.home);
    var cancel = el('button', { class: 'pl-btn', type: 'button', value: 'cancel' }, TEXT.cancel);
    var submit = el('button', { class: 'pl-btn pl-btn--primary', type: 'submit', value: 'unlock' }, TEXT.unlock);
    var openBtn = el('button', { class: 'pl-btn pl-btn--primary', type: 'button', hidden: '' }, TEXT.openLink);
    actions.append(home, cancel, submit, openBtn);
    form.append(title, desc, label, error, hint, actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);

    // Keep Tab inside the dialog (showModal already makes the page inert).
    dialog.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var items = Array.prototype.filter.call(
        dialog.querySelectorAll('a[href], button, input'),
        function (n) {
          return !n.hidden && !n.disabled && n.offsetParent !== null;
        },
      );
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    ui = {
      dialog: dialog,
      form: form,
      title: title,
      desc: desc,
      label: label,
      input: input,
      error: error,
      hint: hint,
      home: home,
      cancel: cancel,
      submit: submit,
      openBtn: openBtn,
      handlers: null,
    };
  }

  function setError(message) {
    ui.error.textContent = message || '';
    ui.input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function setBusy(busy) {
    ui.submit.disabled = busy;
    ui.submit.textContent = busy ? TEXT.checking : TEXT.unlock;
    ui.input.readOnly = busy;
    ui.form.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function detach() {
    if (!ui || !ui.handlers) return;
    var h = ui.handlers;
    ui.form.removeEventListener('submit', h.submit);
    ui.cancel.removeEventListener('click', h.cancel);
    ui.dialog.removeEventListener('cancel', h.esc);
    ui.openBtn.removeEventListener('click', h.open);
    ui.handlers = null;
  }

  function closeDialog() {
    detach();
    if (ui && ui.dialog.open) ui.dialog.close();
    if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }

  function showDialog(mode) {
    if (!ui) buildDialog();
    detach();
    if (!ui.dialog.open) lastFocus = document.activeElement;
    var unlocked = mode === 'blocked';
    ui.title.textContent = unlocked ? TEXT.blockedTitle : TEXT.title;
    ui.desc.textContent = unlocked
      ? TEXT.blockedDesc
      : mode === 'page'
        ? TEXT.descPage
        : mode === 'reveal'
          ? TEXT.descReveal
          : TEXT.descLink;
    ui.label.hidden = unlocked;
    ui.hint.hidden = unlocked;
    ui.submit.hidden = unlocked;
    ui.openBtn.hidden = !unlocked;
    ui.home.hidden = mode !== 'page';
    ui.cancel.textContent = unlocked ? TEXT.close : TEXT.cancel;
    ui.input.value = '';
    setError('');
    setBusy(false);
    if (!ui.dialog.open) ui.dialog.showModal();
    (unlocked ? ui.openBtn : ui.input).focus();
  }

  /**
   * Ask for the code. Resolves the decrypted table, or null when cancelled.
   * Wrong or empty codes keep the dialog open; nothing navigates until the
   * payload decrypts.
   */
  function requestUnlock(mode) {
    return new Promise(function (resolve) {
      showDialog(mode);
      var busy = false;
      var done = false;
      function finish(result) {
        if (done) return;
        done = true;
        closeDialog();
        resolve(result);
      }
      var handlers = {
        submit: function (e) {
          e.preventDefault();
          if (busy) return;
          var code = ui.input.value;
          if (!code.trim()) {
            setError(TEXT.empty);
            ui.input.focus();
            return;
          }
          if (!Core || !data.payload) {
            setError(!Core || !window.crypto || !window.crypto.subtle ? TEXT.noCrypto : TEXT.missing);
            return;
          }
          busy = true;
          setBusy(true);
          setError('');
          Core.open(code, data.payload).then(
            function (result) {
              busy = false;
              if (done) return;
              setBusy(false);
              if (!result.ok) {
                setError(result.empty ? TEXT.empty : TEXT.wrong);
                ui.input.value = '';
                ui.input.focus();
                return;
              }
              ui.input.value = '';
              saveSession(result.table);
              finish(result.table);
            },
            function (err) {
              busy = false;
              if (done) return;
              setBusy(false);
              setError(err && err.code === 'no-crypto' ? TEXT.noCrypto : TEXT.corrupt);
              ui.input.focus();
            },
          );
        },
        cancel: function () {
          finish(null);
        },
        esc: function (e) {
          e.preventDefault();
          finish(null);
        },
        open: function () {},
      };
      ui.handlers = handlers;
      ui.form.addEventListener('submit', handlers.submit);
      ui.cancel.addEventListener('click', handlers.cancel);
      ui.dialog.addEventListener('cancel', handlers.esc);
    });
  }

  /** The new tab was blocked after the async check: offer a button (a fresh user gesture). */
  function offerOpen(url) {
    showDialog('blocked');
    var handlers = {
      submit: function (e) {
        e.preventDefault();
      },
      cancel: function () {
        closeDialog();
      },
      esc: function (e) {
        e.preventDefault();
        closeDialog();
      },
      open: function () {
        window.open(url, '_blank', 'noopener');
        closeDialog();
      },
    };
    ui.handlers = handlers;
    ui.form.addEventListener('submit', handlers.submit);
    ui.cancel.addEventListener('click', handlers.cancel);
    ui.dialog.addEventListener('cancel', handlers.esc);
    ui.openBtn.addEventListener('click', handlers.open);
  }

  /** A message with only a Close button. */
  function notify(message) {
    showDialog('blocked');
    ui.title.textContent = TEXT.title;
    ui.desc.textContent = message;
    ui.openBtn.hidden = true;
    var handlers = {
      submit: function (e) {
        e.preventDefault();
      },
      cancel: function () {
        closeDialog();
      },
      esc: function (e) {
        e.preventDefault();
        closeDialog();
      },
      open: function () {},
    };
    ui.handlers = handlers;
    ui.form.addEventListener('submit', handlers.submit);
    ui.cancel.addEventListener('click', handlers.cancel);
    ui.dialog.addEventListener('cancel', handlers.esc);
    ui.cancel.focus();
  }

  // ---------- navigation ----------

  /** Inside the click that started it: window.open is allowed. */
  function goNow(url, newTab) {
    if (newTab) window.open(url, '_blank', 'noopener');
    else window.location.assign(url);
  }

  /** After an await the popup blocker may refuse a new tab; report whether it opened. */
  function goLater(url, newTab) {
    if (!newTab) {
      window.location.assign(url);
      return true;
    }
    var w = null;
    try {
      w = window.open('', '_blank');
    } catch (e) {
      w = null;
    }
    if (!w) return false;
    try {
      w.opener = null;
    } catch (e) {}
    w.location.href = url;
    return true;
  }

  function open(id, options) {
    var forceNewTab = !!(options && options.newTab);
    var pub = Object.prototype.hasOwnProperty.call(publicLinks, id) ? publicLinks[id] : null;
    if (pub) {
      goNow(pub.href, forceNewTab || pub.newTab);
      return Promise.resolve(true);
    }
    if (!data.payload) return Promise.resolve(false);
    var links = readSession();
    var entry = links && Object.prototype.hasOwnProperty.call(links, id) ? links[id] : null;
    if (entry) {
      goNow(entry.href, forceNewTab || entry.newTab);
      return Promise.resolve(true);
    }
    // The tab lost its session (e.g. hidden in another place): ask again.
    return requestUnlock('link').then(function (table) {
      if (!table) return false;
      renderPrivateCards(table);
      var e = Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
      if (!e) {
        notify(TEXT.missing);
        return false;
      }
      if (!goLater(e.href, forceNewTab || e.newTab)) offerOpen(e.href);
      return true;
    });
  }

  // ---------- private card: button → code → list ----------

  var ARROW = {
    internal: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    external: '<path d="M7 17 17 7M8 7h9v9"/>',
  };

  function displayOf(href) {
    try {
      var u = new URL(href, window.location.origin);
      return u.host + u.pathname.replace(/\/$/, '');
    } catch (e) {
      return '';
    }
  }

  /** Same markup as ListCard.astro, built with textContent (decrypted text is never parsed as HTML). */
  function itemFor(id, entry) {
    var li = el('li', {});
    var btn = el('button', { type: 'button', class: 'list-card__link', 'data-link-id': id });
    var text = el('span', { class: 'list-card__text' });
    text.appendChild(el('span', { class: 'list-card__label' }, entry.label));
    if (entry.description) text.appendChild(el('span', { class: 'list-card__note' }, entry.description));
    text.appendChild(el('span', { class: 'list-card__url' }, displayOf(entry.href)));
    var arrow = el('span', { class: 'list-card__arrow', 'aria-hidden': 'true' });
    arrow.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      (entry.internal ? ARROW.internal : ARROW.external) +
      '</svg>';
    btn.append(text, arrow);
    li.appendChild(btn);
    return li;
  }

  function renderPrivateCards(links) {
    var cards = document.querySelectorAll('[data-private-card]');
    Array.prototype.forEach.call(cards, function (card) {
      var list = card.querySelector('[data-private-list]');
      var reveal = card.querySelector('[data-private-reveal]');
      var hide = card.querySelector('[data-private-hide]');
      if (!list) return;
      list.textContent = '';
      if (links) {
        Object.keys(links).forEach(function (id) {
          list.appendChild(itemFor(id, links[id]));
        });
      }
      list.hidden = !links;
      if (reveal) reveal.hidden = !!links;
      if (hide) hide.hidden = !links;
    });
  }

  /** Show the private links: from this tab's session, else after the access code. */
  function reveal() {
    var links = readSession();
    if (links) {
      renderPrivateCards(links);
      return Promise.resolve(true);
    }
    return requestUnlock('reveal').then(function (table) {
      if (!table) return false;
      renderPrivateCards(table);
      return true;
    });
  }

  function focusFirstPrivateLink(card) {
    var first = card && card.querySelector('[data-private-list] button');
    if (first) first.focus();
  }

  document.addEventListener('click', function (e) {
    var t = e.target instanceof Element ? e.target : null;
    var revealBtn = t && t.closest('[data-private-reveal]');
    if (revealBtn) {
      e.preventDefault();
      var card = revealBtn.closest('[data-private-card]');
      reveal().then(function (shown) {
        if (shown) focusFirstPrivateLink(card);
      });
      return;
    }
    var hideBtn = t && t.closest('[data-private-hide]');
    if (hideBtn) {
      e.preventDefault();
      // Forget this tab's unlock; the code is needed again.
      dropSession();
      renderPrivateCards(null);
      var r = hideBtn.closest('[data-private-card]');
      var again = r && r.querySelector('[data-private-reveal]');
      if (again) again.focus();
    }
  });

  // A tab that already unlocked shows the list without asking.
  if (data.payload) {
    whenBody(function () {
      var links = readSession();
      if (links) renderPrivateCards(links);
    });
  }

  document.addEventListener('click', function (e) {
    var target = e.target instanceof Element ? e.target.closest('button[data-link-id]') : null;
    if (!target || target.disabled) return;
    e.preventDefault();
    open(target.getAttribute('data-link-id'), { newTab: e.ctrlKey || e.metaKey || e.shiftKey });
  });

  // Middle click opens in a new tab, like a normal link.
  document.addEventListener('auxclick', function (e) {
    if (e.button !== 1) return;
    var target = e.target instanceof Element ? e.target.closest('button[data-link-id]') : null;
    if (!target || target.disabled) return;
    e.preventDefault();
    open(target.getAttribute('data-link-id'), { newTab: true });
  });

  // ---------- private page ----------

  function samePage(url) {
    try {
      var u = new URL(url, window.location.origin);
      var norm = function (p) {
        return p.replace(/\/index\.html$/, '/').replace(/\/?$/, '/');
      };
      return u.origin === window.location.origin && norm(u.pathname) === norm(window.location.pathname);
    } catch (e) {
      return false;
    }
  }

  function whenBody(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  var pageReady = null;
  if (pageId) {
    pageReady = new Promise(function (resolve) {
      function opens(links) {
        return (
          !!links &&
          Object.prototype.hasOwnProperty.call(links, pageId) &&
          !!links[pageId] &&
          samePage(links[pageId].href)
        );
      }
      function unlockPage() {
        html.setAttribute('data-private-unlocked', '');
        resolve();
      }
      function setLockedMessage(message) {
        var msg = document.getElementById('pl-locked-msg');
        if (msg && message) msg.textContent = message;
      }
      function prompt() {
        requestUnlock('page').then(function (table) {
          if (table && opens(table)) {
            unlockPage();
            if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
            return;
          }
          setLockedMessage(table ? TEXT.mismatch : TEXT.lockedCancelled);
          var retry = document.getElementById('pl-retry');
          if (retry) retry.focus();
        });
      }

      // Synchronous, in <head>: an unlocked tab never sees the lock screen.
      if (opens(readSession())) {
        unlockPage();
        return;
      }
      whenBody(function () {
        var retry = document.getElementById('pl-retry');
        if (retry) {
          retry.hidden = false;
          retry.addEventListener('click', prompt);
        }
        if (!Core || !data.payload) {
          setLockedMessage(!Core ? TEXT.noCrypto : TEXT.missing);
          return;
        }
        prompt();
      });
    });
  }

  window.PrivateLinks = { open: open, reveal: reveal, pageReady: pageReady };
})();
