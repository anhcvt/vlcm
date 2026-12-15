/*
 * Resource-loader hook for the ORIGINAL Mộng Chí Tôn client (docs/ASSET-AUDIT.md).
 *
 * WHO RUNS IT: the operator, in their OWN logged-in production tab (h5.mongchiton.vn). Nothing in this
 * repo contacts the original server; this file is only text pasted into the console.
 *
 * WHAT IT DOES: wraps the browser's own resource primitives (fetch, XMLHttpRequest.open, HTMLImageElement
 * .src, Audio.src) and RECORDS every CDN/resource URL the client requests. It sends nothing, replays
 * nothing, cancels nothing — it only observes and forwards. This reveals the full set of resources the
 * live client actually loads from cdn-mct.tepaylink.vn, so the offline mirror can be completed from it.
 *
 * HOW:
 *   1. Log in to the original game, enter the world.
 *   2. F12 > Console, paste this whole file, Enter. It prints "installed".
 *   3. Play / open panels / change scenes — every resource request is recorded.
 *   4. __resHook.status()   quick count
 *      __resHook.dump()     { count, byKind, urls:[...] }  -> copy the JSON out
 *      copy(JSON.stringify(__resHook.dump()))              one-liner to clipboard
 *   5. Feed the collected paths to server/scripts/fetch-assets.cjs so the mirror fetches them.
 */
(() => {
  'use strict';
  const S = (window.__resHook = window.__resHook || { urls: new Map(), started: Date.now() });
  if (S._installed) { console.log('%c[reshook]', 'color:#b5651d', 'already installed:', S.urls.size, 'urls'); return 'already'; }
  S._installed = true;
  // Only resources: the game CDN, local /cdn proxy, encrypted .vres, and the res/ and rese/ trees.
  const RES = /cdn-mct\.tepaylink\.vn|\/cdn\/|\/h5\/|\.vres(?:$|\?)|(?:^|\/)res\/|(?:^|\/)rese\//i;
  const kindOf = (p) => {
    if (/\.vres(?:$|\?)/i.test(p) || /\/rese\//i.test(p)) return 'enc';            // avatar/map/bgm/data, encrypted
    if (/ico_big|ico_jpg|icon_/i.test(p)) return 'ico';
    if (/\/art\//i.test(p)) return 'art';
    if (/\.(?:js|css)(?:$|\?)/i.test(p)) return 'code';
    if (/\.(?:png|jpe?g|webp|gif|svg|avif|ktx2?|dds|pvr)(?:$|\?)/i.test(p)) return 'img';
    if (/\.(?:mp3|bgm|ogg|wav|aac|m4a)(?:$|\?)/i.test(p)) return 'audio';
    if (/\.(?:json|atlas|fnt|vmap|vdat|tse|bin|dat|bytes)(?:$|\?)/i.test(p)) return 'data';
    return 'other';
  };
  const rec = (raw, how) => {
    try {
      let url = typeof raw === 'string' ? raw : (raw && (raw.url || raw.href)) || String(raw);
      if (!url || !RES.test(url)) return;
      let u; try { u = new URL(url, location.href); } catch { return; }
      const key = u.origin + u.pathname;
      let e = S.urls.get(key);
      if (!e) { e = { how, kind: kindOf(u.pathname), n: 0 }; S.urls.set(key, e); }
      e.n++;
    } catch (_) {}
  };
  const of = window.fetch;
  if (of) window.fetch = function (input, init) { try { rec(input, 'fetch'); } catch (_) {} return of.apply(this, arguments); };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url) { try { rec(url, 'xhr'); } catch (_) {} return oo.apply(this, arguments); };
  for (const [Proto, label] of [[HTMLImageElement, 'img'], [HTMLAudioElement, 'audio'], [HTMLMediaElement, 'media']]) {
    try {
      const d = Object.getOwnPropertyDescriptor(Proto.prototype, 'src');
      if (d && d.set && !d._reshook) {
        const set = d.set;
        Object.defineProperty(Proto.prototype, 'src', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { try { rec(v, label); } catch (_) {} return set.call(this, v); } });
        Object.getOwnPropertyDescriptor(Proto.prototype, 'src')._reshook = true;
      }
    } catch (_) {}
  }
  S.dump = () => {
    const urls = [...S.urls.entries()].map(([u, e]) => ({ u, kind: e.kind, how: e.how, n: e.n }));
    const byKind = urls.reduce((a, x) => ((a[x.kind] = (a[x.kind] || 0) + 1), a), {});
    return { count: urls.length, byKind, urls };
  };
  S.paths = () => [...S.urls.keys()].map((u) => { try { return new URL(u).pathname.replace(/^\/h5\//, '').replace(/^\/cdn\//, '').replace(/^\//, ''); } catch { return u; } });
  S.status = () => ({ count: S.urls.size, byKind: S.dump().byKind, since: ((Date.now() - S.started) / 1000 | 0) + 's' });
  console.log('%c[reshook]', 'color:#2e8b57', 'installed — every CDN/resource request is now recorded. __resHook.status() / .dump() / copy(JSON.stringify(__resHook.dump()))');
  return 'installed';
})();
