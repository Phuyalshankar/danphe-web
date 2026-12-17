'use strict';

const fs = require('fs');
const path = require('path');

let titanPatroSource = '';
try {
    titanPatroSource = fs.readFileSync(path.join(__dirname, '..', 'core', 'TitanPatro.js'), 'utf8');
} catch (_) {
    titanPatroSource = '';
}

/**
 * WebResilienceRuntime — Generic Framework Client Resilience Layer
 *   1. Bounded LRU Cache (window.__danpheCache)
 *   2. Per-Slot Error Boundary (window.__danpheRunSlot)
 *   3. Offline Mutation Retry Queue (window.__danpheOffline)
 *   4. Live Bikram Sambat Patro (window.__danphePatro from TitanPatro SSOT)
 *   5. 0x00B0 Locale / i18n Register Dictionary (window.__danpheI18n)
 */
class WebResilienceRuntime {
    static getClientScript() {
        return `
        (function(){
          ${titanPatroSource}
        })();

        window.__danpheCache = (function(){
          var MAX = 128;
          var map = new Map();
          var evictions = 0;
          function get(key, ttlMs) {
            if (!map.has(key)) return undefined;
            var hit = map.get(key);
            if (ttlMs && (Date.now() - hit.ts > ttlMs)) { map.delete(key); return undefined; }
            map.delete(key);
            map.set(key, hit);
            return hit.val;
          }
          function set(key, val) {
            if (map.has(key)) map.delete(key);
            while (map.size >= MAX) {
              var oldest = map.keys().next().value;
              if (oldest === undefined) break;
              map.delete(oldest);
              evictions++;
            }
            map.set(key, { val: val, ts: Date.now() });
            return val;
          }
          function invalidate(prefix) {
            if (!prefix) { map.clear(); return; }
            Array.from(map.keys()).forEach(function(k){
              if (String(k).indexOf(prefix) === 0) map.delete(k);
            });
          }
          function size() { return map.size; }
          function evictionCount() { return evictions; }
          return { get: get, set: set, invalidate: invalidate, size: size, evictionCount: evictionCount, maxEntries: MAX };
        })();

        window.__danpheRunSlot = function(slotEl, fn) {
          try {
            var res = fn();
            if (slotEl && slotEl.removeAttribute) slotEl.removeAttribute('data-slot-error');
            return res;
          } catch (err) {
            try { console.error('[DanpheSlotBoundary]', (slotEl && slotEl.id) || 'slot', err); } catch (_) {}
            if (slotEl) {
              slotEl.setAttribute('data-slot-error', '1');
              var box = slotEl.querySelector('.d-slot-err') || document.createElement('div');
              box.className = 'd-slot-err';
              box.setAttribute('style', 'padding:8px 12px;border-radius:10px;border:1px solid rgba(248,113,113,0.45);background:rgba(127,29,29,0.28);color:#fecaca;font-size:12px;margin:4px 0;display:flex;align-items:center;justify-content:space-between;gap:8px;');
              box.textContent = 'Slot recovery: ' + String((err && err.message) || err || 'Render error');
              if (!box.parentNode) slotEl.appendChild(box);
            }
            try { document.dispatchEvent(new CustomEvent('danphe:slot-error', { detail: { element: slotEl, error: String(err && err.message || err) } })); } catch (_) {}
            return null;
          }
        };

        window.__danpheOffline = (function(){
          var Q_KEY = '__danphe_offline_q';
          var MAX_Q = 50;
          var memQ = [];
          try { var saved = localStorage.getItem(Q_KEY); if (saved) memQ = JSON.parse(saved) || []; } catch (_) { memQ = []; }
          function persist() { try { localStorage.setItem(Q_KEY, JSON.stringify(memQ)); } catch (_) {} }
          function enqueue(req) {
            if (!req) return 0;
            if (memQ.length >= MAX_Q) memQ.shift();
            memQ.push({ url: String(req.url || ''), method: String(req.method || 'POST'), body: String(req.body || ''), headers: req.headers || {}, ts: Date.now() });
            persist();
            return memQ.length;
          }
          function count() { return memQ.length; }
          async function flush(senderFn) {
            if (!memQ.length) return 0;
            var fn = senderFn || function(it){ return fetch(it.url, { method: it.method, headers: it.headers, body: it.body }); };
            var sent = 0;
            while (memQ.length) {
              var item = memQ[0];
              try {
                var r = await fn(item);
                if (r && r.ok) { memQ.shift(); persist(); sent++; }
                else break;
              } catch (_) { break; }
            }
            if (sent > 0) {
              try { document.dispatchEvent(new CustomEvent('danphe:offline-flushed', { detail: { count: sent } })); } catch (_) {}
              if (typeof window.__danpheRefreshSisoTables === 'function') window.__danpheRefreshSisoTables();
            }
            return sent;
          }
          window.addEventListener('online', function(){ flush(); });
          return { enqueue: enqueue, count: count, flush: flush };
        })();

        window.__danphePatro = (function(){
          function today() {
            if (typeof window.TitanPatro !== 'undefined' && typeof window.TitanPatro.aja === 'function') return window.TitanPatro.aja();
            return { year: 2083, month: 9, day: 1, isoBs: '2083-09-01', bsMonthStr: '2083-09', bsMonthNameEn: '2083-Poush', monthNameEn: 'Poush', monthName: 'पुस', formatted: '२०८३ पुस १', dayName: 'Wednesday', vaar: 'बुधबार' };
          }
          function hydrateDefaults(root) {
            var scope = root || document;
            var t = today();
            scope.querySelectorAll('[data-bs-default]').forEach(function(el){
              var kind = el.getAttribute('data-bs-default');
              var val = kind === 'month' ? t.bsMonthStr : (kind === 'month-name' ? t.bsMonthNameEn : (kind === 'year' ? String(t.year) : t.isoBs));
              if ('value' in el && !el.getAttribute('data-user-edited')) el.value = val;
            });
          }
          return { today: today, hydrateDefaults: hydrateDefaults };
        })();

        window.__danpheI18n = (function(){
          var dicts = { en: {}, ne: {} };
          var cur = 'en';
          try { cur = localStorage.getItem('danphe_locale') || 'en'; } catch (_) {}
          function register(bundle) {
            if (!bundle || typeof bundle !== 'object') return;
            Object.keys(bundle).forEach(function(loc){
              if (!dicts[loc]) dicts[loc] = {};
              var src = bundle[loc] || {};
              Object.keys(src).forEach(function(k){ dicts[loc][k] = src[k]; });
            });
          }
          function getLocale() { return cur; }
          function t(key, fallback) {
            var d = dicts[cur] || {};
            if (d[key] !== undefined) return d[key];
            return (dicts.en && dicts.en[key] !== undefined) ? dicts.en[key] : (fallback !== undefined ? fallback : key);
          }
          function apply(root) {
            var scope = root || document;
            scope.querySelectorAll('[data-i18n]').forEach(function(el){
              var k = el.getAttribute('data-i18n');
              if (!k) return;
              if (!el.getAttribute('data-i18n-en')) el.setAttribute('data-i18n-en', el.textContent || '');
              var txt = t(k, el.getAttribute('data-i18n-en'));
              if (txt && el.textContent !== txt) el.textContent = txt;
            });
            try { document.documentElement.setAttribute('data-locale', cur); document.documentElement.lang = cur; } catch (_) {}
          }
          function setLocale(loc) {
            cur = String(loc || 'en').toLowerCase() === 'ne' ? 'ne' : 'en';
            try { localStorage.setItem('danphe_locale', cur); } catch (_) {}
            if (typeof state !== 'undefined') { state['0x00b0'] = cur; state['locale::current'] = cur; }
            apply();
            try { document.dispatchEvent(new CustomEvent('danphe:locale-changed', { detail: { locale: cur } })); } catch (_) {}
            return cur;
          }
          return { register: register, setLocale: setLocale, getLocale: getLocale, t: t, apply: apply };
        })();
        `;
    }
}

module.exports = WebResilienceRuntime;
