/**
 * The community-plugin sandbox document (M4).
 *
 * This module is pure and shared by the browser only. It builds the `srcdoc` that runs a
 * submitted plugin and injects the tiny SDK that talks to the host over postMessage.
 *
 * Boundary rules (do not relax without reading spec §5.5 / §9.4):
 *   - the iframe is an opaque origin: no `allow-same-origin`, ever;
 *   - the document's CSP is `default-src 'none'`: no network at all, only inline
 *     scripts/styles and data/blob images;
 *   - the SDK is the only bridge. It cannot read cookies or call our APIs directly.
 */

export const PLUGIN_MESSAGE_CALL = 'call'
export const PLUGIN_MESSAGE_RESULT = 'result'
export const PLUGIN_RPC_TIMEOUT_MS = 15_000

/** Deny-by-default CSP for a plugin document. No connect-src, so fetch/XHR/WS are dead. */
const PLUGIN_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

/**
 * Runs inside the iframe before any plugin code. Keep it ES5-ish: we do not know what
 * browser the viewer has, and a syntax error here would make every plugin look broken.
 */
const PLUGIN_SDK = `(function () {
  'use strict';
  var seq = 0;
  var pending = Object.create(null);

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || data.__hez_plugin !== '${PLUGIN_MESSAGE_RESULT}') return;
    var entry = pending[data.rid];
    if (!entry) return;
    delete pending[data.rid];
    clearTimeout(entry.timer);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new Error(typeof data.error === 'string' ? data.error : '插件调用失败'));
  });

  function call(method, params) {
    return new Promise(function (resolve, reject) {
      var rid = ++seq;
      var timer = setTimeout(function () {
        delete pending[rid];
        reject(new Error('接口调用超时'));
      }, ${PLUGIN_RPC_TIMEOUT_MS});
      pending[rid] = { resolve: resolve, reject: reject, timer: timer };
      try {
        parent.postMessage({
          __hez_plugin: '${PLUGIN_MESSAGE_CALL}',
          rid: rid,
          method: method,
          params: params || {}
        }, '*');
      } catch (error) {
        clearTimeout(timer);
        delete pending[rid];
        reject(error);
      }
    });
  }

  var api = {
    call: call,
    space: { get: function () { return call('space.get'); } },
    me: { get: function () { return call('me.get'); } },
    members: { list: function () { return call('members.list'); } },
    config: { get: function () { return call('config.get'); } },
    store: {
      get: function (key) { return call('store.get', { key: key }); },
      set: function (key, value) { return call('store.set', { key: key, value: value }); },
      remove: function (key) { return call('store.remove', { key: key }); },
      clear: function () { return call('store.clear'); },
      usage: function () { return call('store.usage'); }
    },
    content: {
      list: function (options) { return call('content.list', options || {}); },
      create: function (input) { return call('content.create', input || {}); },
      update: function (input) { return call('content.update', input || {}); },
      delete: function (id) { return call('content.delete', { id: id }); }
    }
  };

  window.hic = api;
  window.hez = api;
})();`

const RESET_CSS = `html,body{margin:0;padding:0;background:transparent}*,*::before,*::after{box-sizing:border-box}`

function injection(): string {
  return (
    `<meta http-equiv="Content-Security-Policy" content="${PLUGIN_CSP}">` +
    `<style>${RESET_CSS}</style>` +
    `<script>${PLUGIN_SDK}</script>`
  )
}

/**
 * Put the CSP and SDK at the very start of the document's head. A fragment becomes a
 * proper document; a full document keeps its own markup so plugins can use `<style>` in
 * `<head>` normally.
 */
export function buildPluginSrcDoc(code: string): string {
  const head = /<head[^>]*>/i.exec(code)
  if (head) {
    const at = head.index + head[0].length
    return code.slice(0, at) + injection() + code.slice(at)
  }
  const html = /<html[^>]*>/i.exec(code)
  if (html) {
    const at = html.index + html[0].length
    return `${code.slice(0, at)}<head>${injection()}</head>${code.slice(at)}`
  }
  // A bare fragment: wrap it. The SDK must run before the author's scripts.
  return `<!doctype html><html><head>${injection()}</head><body>${code}</body></html>`
}
