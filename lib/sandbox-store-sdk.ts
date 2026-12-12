/**
 * 小程序存储桥 —— 注入沙箱里的那段脚本，以及两端口径的消息约定。**两套存储都在这儿**：
 *
 *   `hez.storage`  个人存储：我在这个小程序里存的东西，只有我看得到（每人每份 1MB）
 *   `hez.shared`   共享存储：一个小程序一格，所有人看同一份（算小程序主人的，另开 256KB）
 *
 * ★ 这是全站**唯一**一处往沙箱里塞东西的地方，也是唯一一个对盒子开放的站内接口。
 * 用户 2026-09-18 定的「不提供任何站内接口」，后来因为「小程序得能存下一点东西」
 * 开了这个口子；开多大写在下面，别再扩大：
 *
 *   - 盒子只能读写**这两格**的字符串，没有别的动词（不是 fetch、不是代理）。
 *   - 消息里**只有 key/value**，没有 programId、没有用户名 —— 那两个在宿主手里
 *     （见 app/shell/SandboxFrame.tsx），盒子说了不算，所以伪造不出来。
 *   - 共享存储里也**只有「这条是不是我写的」**（mine / me()），认不出别人是谁。
 *
 * 同步是怎么做到的：宿主先把数据取回来，**内联注入**在用户代码之前，于是读操作
 * 一上来就有值（个人存储连写都是同步的：改内存镜像 + 微任务合并上报，见
 * app/shell/sandbox-store-bridge.ts）。**共享存储只有读是同步的，写要 await** ——
 * 共享的东西本来就得问过服务器才知道算不算数（比如「列表满没满」「我还剩多少额度」）。
 *
 * 这段脚本跑在不透明源里，跟用户代码同一个世界（不是闭包隔离），所以：
 * 它必须**不依赖任何本站资源**、必须自己扛住用户代码乱改（比如把 window.hez 覆盖掉），
 * 也**绝不能**被用户代码里的报错带崩（一切都包在 IIFE 里）。
 */

/** 盒子 → 宿主：个人存储的一包改动（这些 key 变成了这些值 / 这些 key 没了） */
export const MSG_OPS = 'hez.ops'
/** 盒子 → 宿主：个人存储清空这一格 */
export const MSG_CLEAR = 'hez.clear'
/** 盒子 → 宿主：个人存储现在就落盘（盒子自己要走了） */
export const MSG_FLUSH = 'hez.flush'
/** 盒子 → 宿主：我起来了（宿主收到就回一包权威全量，见 MSG_SYNC） */
export const MSG_HELLO = 'hez.hello'
/** 宿主 → 盒子：权威全量（盒子重新导航之后那份注入的数据就已经旧了） */
export const MSG_SYNC = 'hez.sync'
/** 宿主 → 盒子：个人存储上一包的结果 */
export const MSG_RESULT = 'hez.result'

/** 盒子 → 宿主：共享存储的一次操作（写，或者 refresh） */
export const MSG_SHARED = 'hez.shared'
/** 宿主 → 盒子：共享存储那次操作的结果 */
export const MSG_SHARED_RESULT = 'hez.shared.result'

/** 盒子 → 宿主：请宿主代开一个新标签跳去外站（盒子自己开不了，沙箱不给 allow-popups） */
export const MSG_EXTERNAL = 'hez.external'
/** 宿主 → 盒子：那次跳转的结果（开了 / 用户拒了 / 被浏览器拦了 / 地址不合法） */
export const MSG_EXTERNAL_RESULT = 'hez.external.result'

export interface StoreInit {
  /** 个人存储现在长什么样（宿主刚取回来的） */
  values: Record<string, string>
  /**
   * 这个人在**全站**小程序数据里已经用了多少字节（服务端口径）。
   *
   * ★ 只有宿主桥的用量显示用它（`StoreUsage.used`）。沙箱里 `hez.storage.used()`
   *   报的是**这一格自己**的大小 —— 2026-10-04 起上限按格算，别拿跨小程序的总数去对。
   */
  used: number
  /**
   * **这一格**（我 × 这个小程序）的字节上限。
   *
   * ★ 2026-10-04 的改名换姓：它以前是「这个人的总额度」（跨小程序那笔，已取消）。
   *   现在由宿主从 lib/program-limits.ts 的 PROGRAM_DATA_NAMESPACE_MAX 传进来，
   *   也就是 `hez.storage.total()` 报的那个数。**0 = 没有上限**（协议消息里还是同一个字段）。
   */
  total: number
  /**
   * 个人存储是否落盘。
   *
   * false = 只在内存里（管理员审核预览、作者还没提交的新建预览、取不到数据）。
   * 这种情况下一包都不发、连消息都不听 —— 盒子里的行为完全一样，只是关掉就没了。
   * 共享存储在这是 false 的时候也用不了（写会被拒）。
   */
  persist: boolean
  /** 开局就摆在 `hez.storage.error` 上的一句话（只在「本来该存却没取到」时给） */
  note?: string

  /* ---- 共享存储 ---- */
  /** 共享存储现在长什么样：kv=键值，lists=一条条列表 */
  shared: {
    kv: Record<string, unknown>
    lists: Record<string, unknown>
  }
  /** 共享存储能不能用（取不到快照、或者只是预览，就是 false） */
  sharedOk: boolean
  /** 我在这个小程序里的**不透明编号**（用来认「这条是我写的」） */
  me: string
  /** 共享存储用量（这是**作者**的额度，不是我的） */
  sharedUsed: number
  sharedTotal: number
  /**
   * 这一份准不准调 `hez.openExternal`（跳站外）。
   *
   * **默认不准**，管理员在审核页里按份开（名单见 lib/program-external.ts）。
   * 宿主那边还会再判一次 —— 这里只是让 SDK 早点给出「你没这个权限」，
   * 不是那道闸本身。
   *
   * **可选**：漏传 = 没有权限（SDK 里判的是 `=== true`）——
   * 「忘了写」朝「不给」倒，这个方向是安全的。
   */
  canExternal?: boolean
  /** 开局摆在 `hez.shared.error` 上的一句话（只在「本来能用却没取到」时给） */
  sharedNote?: string
}

/**
 * 把值转成能安全塞进 `<script>` 的字面量。
 *
 * 只做一件事：把 `<` 转义掉。不转的话，用户存进去的 `</script>` 会当场把脚本标签
 * 提前闭合，后面全是可注入的 HTML —— 这是**唯一**一条从这个口子进来的注入路径，
 * 所以转义放在最外面一层，别指望调用方自己想起来。
 * （顺带把 U+2028/2029 也转掉：它们在老引擎里是字符串字面量的换行符。）
 */
function jsLiteral(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * 生成注入脚本。**必须是完整一段 `<script>`**，由 `injectBeforeUserCode` 插在
 * 用户 HTML 的最前面（见那个函数的注释：插错位置会把文档推进怪异模式）。
 */
export function sandboxStoreScript(init: StoreInit): string {
  const data = jsLiteral({
    values: init.values,
    /* `used` 不进沙箱：跨小程序的总数是**宿主桥**的显示用的，SDK 里 used() 只报这一格 */
    total: init.total,
    persist: init.persist,
    note: init.note ?? null,
    shared: init.shared,
    sharedOk: init.sharedOk,
    me: init.me,
    sharedUsed: init.sharedUsed,
    sharedTotal: init.sharedTotal,
    sharedNote: init.sharedNote ?? null,
    /* 漏传 = 没有权限（SDK 里判的是 === true）—— 「忘了写」朝「不给」倒 */
    canExternal: init.canExternal === true,
  })

  /*
   * 下面这段是**纯 JS**，会被原样塞进沙箱。几条自我约束：
   *   - 不用模板字符串、不用 `?.` / `??`：壳可能跑在别人的老 WebView 里。
   *   - 不用任何外部依赖，一个字都不许引。
   *   - 全部变量关在 IIFE 里，不往 window 上挂中间态（只挂 hez / 两个垫片）。
   */
  return `<script>/* 小程序存储 · 宿主注入，别改 */
(function () {
  'use strict';
  var INIT = ${data};

  var PERSIST = INIT.persist === true;
  var TOTAL = typeof INIT.total === 'number' ? INIT.total : 0;
  var MSG_OPS = ${JSON.stringify(MSG_OPS)};
  var MSG_CLEAR = ${JSON.stringify(MSG_CLEAR)};
  var MSG_FLUSH = ${JSON.stringify(MSG_FLUSH)};
  var MSG_HELLO = ${JSON.stringify(MSG_HELLO)};
  var MSG_SYNC = ${JSON.stringify(MSG_SYNC)};
  var MSG_RESULT = ${JSON.stringify(MSG_RESULT)};
  var MSG_SHARED = ${JSON.stringify(MSG_SHARED)};
  var MSG_SHARED_RESULT = ${JSON.stringify(MSG_SHARED_RESULT)};
  var MSG_EXTERNAL = ${JSON.stringify(MSG_EXTERNAL)};
  var MSG_EXTERNAL_RESULT = ${JSON.stringify(MSG_EXTERNAL_RESULT)};

  function nullMap() { return Object.create(null) }
  function own(obj, k) { return Object.prototype.hasOwnProperty.call(obj, k) }
  function each(obj, fn) { for (var k in obj) { if (own(obj, k)) fn(k, obj[k]) } }
  function copyOf(obj) { var out = nullMap(); each(obj, function (k, v) { out[k] = v }); return out }

  var encoder = null;
  try { encoder = window.TextEncoder ? new TextEncoder() : null } catch (e) { encoder = null }
  function byteLen(s) {
    if (encoder) { try { return encoder.encode(s).length } catch (e) {} }
    return s.length;
  }
  function bytesOf(ns) { var n = 0; each(ns, function (k, v) { n += byteLen(k) + byteLen(v) }); return n }

  function post(msg) {
    try { window.parent.postMessage(msg, '*') } catch (e) {}
  }

  /* ================= 个人存储：我存的东西 ================= */

  var mirror = nullMap();
  var key;
  for (key in INIT.values) {
    if (own(INIT.values, key)) mirror[key] = INIT.values[key];
  }

  var lastError = typeof INIT.note === 'string' ? INIT.note : null;

  /* ---- 上报：改动一发生就报，微任务里合并成一条 ---- */
  var pendingSet = nullMap();
  var pendingRemove = [];
  var cleared = false;
  var scheduled = false;

  function flushOut() {
    scheduled = false;
    if (!PERSIST) return;
    if (cleared) {
      cleared = false;
      post({ __hez: MSG_CLEAR });        /* 清空在前：宿主按到达顺序处理 */
    }
    var keys = Object.keys(pendingSet);
    if (keys.length > 0 || pendingRemove.length > 0) {
      var set = nullMap();
      for (var i = 0; i < keys.length; i++) set[keys[i]] = pendingSet[keys[i]];
      post({ __hez: MSG_OPS, set: set, remove: pendingRemove });
      pendingSet = nullMap();
      pendingRemove = [];
    }
  }

  function queue() {
    if (scheduled) return;
    scheduled = true;
    if (typeof window.queueMicrotask === 'function') window.queueMicrotask(flushOut);
    else setTimeout(flushOut, 0);
  }

  function setError(msg) {
    lastError = msg;
    try { if (typeof api.onError === 'function') api.onError(msg) } catch (e) {}
  }

  /* ---- 对小程序公开的那一个接口 ---- */
  var api = {
    /** 取一个值；没有就返回 null（跟 localStorage 一样，值永远是字符串） */
    get: function (k) {
      var v = mirror[String(k)];
      return v === undefined ? null : v;
    },
    /** 存一个值。**立刻返回**，落盘在后台进行 */
    set: function (k, v) {
      var name = String(k);
      var value = (v === undefined || v === null) ? '' : String(v);
      mirror[name] = value;
      pendingSet[name] = value;
      for (var i = pendingRemove.length - 1; i >= 0; i--) {
        if (pendingRemove[i] === name) pendingRemove.splice(i, 1);
      }
      queue();
    },
    remove: function (k) {
      var name = String(k);
      delete mirror[name];
      delete pendingSet[name];
      if (pendingRemove.indexOf(name) === -1) pendingRemove.push(name);
      queue();
    },
    /** 这个 key 存在吗（省得跟 null 混） */
    has: function (k) { return own(mirror, String(k)) },
    keys: function () { return Object.keys(mirror) },
    /** 清空「我 + 这个小程序」这一整格 */
    clear: function () {
      mirror = nullMap();
      pendingSet = nullMap();          /* 清空之前的那些改动已经没意义了 */
      pendingRemove = [];
      cleared = true;
      queue();
    },
    /** 现在就落盘（想做个「保存」按钮的话用得上） */
    flush: function () { if (PERSIST) post({ __hez: MSG_FLUSH }) },
    /**
     * 这一格用了多少字节（我在这份小程序里存的东西；key 名和值都算，
     * 跟服务端算额度的口径一致）—— 对着 total() 看满没满。
     * ★ 2026-10-04 起上限按格算，不再报「所有小程序合计」（那个总账取消了）。
     */
    used: function () { return bytesOf(mirror) },
    /** 这一格的上限（由宿主下发；0 = 没有上限） */
    total: function () { return TOTAL },
    /** 出错时是给人看的一句话，平时是 null */
    onError: null,
  };
  Object.defineProperty(api, 'error', { get: function () { return lastError }, enumerable: true });

  /* ================= 共享存储：一个小程序一格，所有人共用 ================= */

  var SHARED_OK = INIT.sharedOk === true;
  var sharedMe = typeof INIT.me === 'string' ? INIT.me : '';
  var sharedUsed = typeof INIT.sharedUsed === 'number' ? INIT.sharedUsed : 0;
  var sharedTotal = typeof INIT.sharedTotal === 'number' ? INIT.sharedTotal : 0;
  var sharedError = typeof INIT.sharedNote === 'string' ? INIT.sharedNote : null;
  var sharedKv = nullMap();
  var sharedLists = nullMap();

  function readShared(snapshot) {
    sharedKv = nullMap();
    sharedLists = nullMap();
    var kv = (snapshot && snapshot.kv) || {};
    each(kv, function (k, e) {
      if (e && typeof e === 'object') {
        sharedKv[k] = { v: String(e.v), at: Number(e.at) || 0, mine: e.mine === true };
      }
    });
    var lists = (snapshot && snapshot.lists) || {};
    each(lists, function (k, arr) {
      var out = [];
      if (arr && arr.length) {
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i];
          out.push({ id: String(it.id), v: String(it.v), at: Number(it.at) || 0, mine: it.mine === true });
        }
      }
      sharedLists[k] = out;
    });
  }
  readShared(INIT.shared);

  /* 请求 / 应答：共享存储的写要等服务器点头，所以这里是有去有回的 */
  var reqSeq = 0;
  var pendingReqs = nullMap();

  function setSharedError(msg) {
    sharedError = msg;
    try { if (typeof sharedApi.onError === 'function') sharedApi.onError(msg) } catch (e) {}
  }

  function sharedRequest(op, payload) {
    return new Promise(function (resolve, reject) {
      if (!SHARED_OK) {
        var why = '共享存储现在用不了（预览里、或者没取到数据）';
        setSharedError(why);
        reject(new Error(why));
        return;
      }
      var rid = ++reqSeq;
      var pack = { __hez: MSG_SHARED, rid: rid, op: op };
      if (payload) each(payload, function (k, v) { pack[k] = v });
      var entry = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () {
          delete pendingReqs[rid];
          setSharedError('共享存储没反应，等会儿再试');
          reject(new Error('共享存储没反应，等会儿再试'));
        }, 10000),
      };
      pendingReqs[rid] = entry;
      post(pack);
    });
  }

  function onSharedResult(d) {
    var entry = pendingReqs[d.rid];
    if (!entry) return;
    delete pendingReqs[d.rid];
    clearTimeout(entry.timer);
    if (d.ok !== true) {
      var msg = typeof d.error === 'string' ? d.error : '操作失败';
      setSharedError(msg);
      entry.reject(new Error(msg));
      return;
    }
    setSharedError(null);
    if (typeof d.used === 'number') sharedUsed = d.used;
    if (typeof d.total === 'number') sharedTotal = d.total;
    entry.resolve(d);
  }

  /** 本地镜像也跟着改一下，不然「我刚写的」自己都读不到 */
  function mirrorSet(k, v, at) {
    sharedKv[k] = { v: String(v), at: at, mine: true };
  }
  function mirrorAppend(k, item) {
    var list = sharedLists[k] ? sharedLists[k].slice() : [];
    list.push(item);
    sharedLists[k] = list;
  }

  var sharedApi = {
    /** 读一个共享的值（同步；没有就是 null） */
    get: function (k) {
      var e = sharedKv[String(k)];
      return e ? e.v : null;
    },
    /** 写一个共享的值（**要 await**；后写的覆盖先写的） */
    set: function (k, v) {
      var name = String(k);
      var value = (v === undefined || v === null) ? '' : String(v);
      return sharedRequest('set', { key: name, value: value }).then(function (d) {
        mirrorSet(name, value, d.data && d.data.at);
      });
    },
    remove: function (k) {
      var name = String(k);
      return sharedRequest('remove', { key: name }).then(function () {
        delete sharedKv[name];
        delete sharedLists[name];
      });
    },
    /** 加一（原子；两个人同时加不会丢）—— 返回加完之后的值 */
    inc: function (k, n) {
      var name = String(k);
      var by = typeof n === 'number' && isFinite(n) ? Math.trunc(n) : 1;
      return sharedRequest('inc', { key: name, by: by }).then(function (d) {
        var value = d.data && d.data.value;
        mirrorSet(name, value, d.data && d.data.at);
        return Number(value);
      });
    },
    /** 读一条列表（同步）—— [{ id, v, at, mine }]，最早的在前面 */
    list: function (k) {
      var arr = sharedLists[String(k)] || [];
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        out.push({ id: arr[i].id, v: arr[i].v, at: arr[i].at, mine: arr[i].mine });
      }
      return out;
    },
    /** 往列表后面加一条（原子，不会互相覆盖）—— 要 await，返回 { id, at } */
    append: function (k, v) {
      var name = String(k);
      var value = (v === undefined || v === null) ? '' : String(v);
      return sharedRequest('append', { key: name, value: value }).then(function (d) {
        var item = { id: d.data && d.data.id, v: value, at: d.data && d.data.at, mine: true };
        mirrorAppend(name, item);
        return item;
      });
    },
    /** 删列表里的一条 —— **只能删自己写的**（服务器说了算） */
    del: function (k, id) {
      var name = String(k);
      return sharedRequest('del', { key: name, entryId: String(id) }).then(function () {
        var arr = sharedLists[name] || [];
        var kept = [];
        for (var i = 0; i < arr.length; i++) { if (arr[i].id !== String(id)) kept.push(arr[i]) }
        sharedLists[name] = kept;
      });
    },
    /** 有哪些共享的键（列表和键值都算） */
    keys: function () {
      var out = [], seen = nullMap(), k;
      for (k in sharedKv) { if (own(sharedKv, k) && !seen[k]) { seen[k] = 1; out.push(k) } }
      for (k in sharedLists) { if (own(sharedLists, k) && !seen[k]) { seen[k] = 1; out.push(k) } }
      return out;
    },
    /** 我在这个小程序里的编号：同一个人永远一样，换个程序就变，认不出账号 */
    me: function () { return sharedMe },
    /**
     * 重新拉一份最新的（**要 await**）。
     * 别人写的东西不会自己冒出来 —— 想「刷新看最新留言」就调它。
     */
    refresh: function () {
      return sharedRequest('refresh').then(function (d) {
        var snap = d.data || {};
        readShared(snap);
        if (typeof snap.me === 'string') sharedMe = snap.me;
      });
    },
    /** 这一格用了多少 / 一共多少（**作者的**额度，不是我的） */
    used: function () { return sharedUsed },
    total: function () { return sharedTotal },
    onError: null,
  };
  Object.defineProperty(sharedApi, 'error', { get: function () { return sharedError }, enumerable: true });

  /* ================= 消息收发 ================= */

  function onMessage(ev) {
    /* ★ 认人：只有父页面说的话算数。
       别的盒子（另一个小程序）也能往我们这儿 postMessage —— 它们不该能指挥我们的存储 */
    if (ev.source !== window.parent) return;
    var d = ev.data;
    if (!d || typeof d !== 'object') return;

    if (d.__hez === MSG_SYNC) {
      /* 宿主是权威：整体换掉镜像（盒子自己导航过之后，注入那份已经旧了） */
      mirror = nullMap();
      if (d.values && typeof d.values === 'object') {
        each(d.values, function (k, v) { if (typeof v === 'string') mirror[k] = v });
      }
      if (typeof d.total === 'number') TOTAL = d.total;
      return;
    }

    if (d.__hez === MSG_RESULT) {
      if (d.ok) {
        lastError = null;
        if (typeof d.total === 'number') TOTAL = d.total;
      } else {
        setError(d.error || '保存失败');
      }
      return;
    }

    if (d.__hez === MSG_SHARED_RESULT) onSharedResult(d);

    if (d.__hez === MSG_EXTERNAL_RESULT) onExternalResult(d);
  }

  /* ---- 垫片：盒子里本来没有这俩，访问就直接抛错 ---- */
  function sessionBacked() {
    var box = nullMap();
    return {
      get: function (k) { return own(box, k) ? box[k] : null },
      set: function (k, v) { box[k] = v },
      remove: function (k) { delete box[k] },
      clear: function () { box = nullMap() },
      keys: function () { return Object.keys(box) },
    };
  }

  /** 把我们的存取包成 localStorage 那副样子（老代码/AI 写的代码不用改就能跑） */
  function webStorageFacade(backing) {
    var out = {
      getItem: function (k) { var v = backing.get(String(k)); return v === null ? null : v },
      setItem: function (k, v) { backing.set(String(k), (v === undefined || v === null) ? 'null' : String(v)) },
      removeItem: function (k) { backing.remove(String(k)) },
      clear: function () { backing.clear() },
      key: function (i) { var ks = backing.keys(); i = Number(i) || 0; return (i >= 0 && i < ks.length) ? ks[i] : null },
    };
    Object.defineProperty(out, 'length', { get: function () { return backing.keys().length } });
    return out;
  }

  /* window.localStorage 在不透明源里是个会抛错的 getter，只能 defineProperty 盖掉它。
     ★ 装不上也不算错：某些引擎里这个属性不可配置，那就没有 localStorage、但 hez.* 照常。
     功能正确性**绝不能**挂在垫片上 —— 垫片只是「让外面写的代码也能跑」的善意。 */
  var shimmed = false;
  try {
    Object.defineProperty(window, 'localStorage', {
      value: webStorageFacade(api), configurable: true, writable: true
    });
    shimmed = true;
  } catch (e) { shimmed = false }
  try {
    /* sessionStorage 的语义正好对得上：它就活到这份文档关掉为止 */
    Object.defineProperty(window, 'sessionStorage', {
      value: webStorageFacade(sessionBacked()), configurable: true, writable: true
    });
  } catch (e) {}

  /* ================= 跳外站：请宿主代开一个新标签 ================= */

  /*
   * 盒子**自己开不了**：沙箱刻意不给 allow-popups / allow-top-navigation
   * （见 SandboxFrame 顶上那三条铁律），window.open 在这儿是个哑炮，
   * 带 target 的链接也一样。所以只能请宿主 —— 它不在沙箱里。
   *
   * ★ 授权是**按份给**的：canExternal 为真是前提。默认谁都不给，
   *   管理员在审核页里按份开（名单见 lib/program-external.ts）。
   * ★ 地址合不合法、要不要放行，**一律由宿主与服务端说了算**，这儿不自己判 ——
   *   盒子说什么是不可信的（这正是「校验放在把控的那一端」）。
   * ★ 会弹一个确认框问用户「要不要去」，所以这个 Promise 可能等一会儿 ——
   *   超时给足一分钟，别让人还在看提示就被判超时。
   *
   * ⚠️ 这段是塞在**模板字符串**里的：注释里不能出现反引号（会当场把字符串截断，
   *   tsc 报的是一堆莫名其妙的 ';' expected），也不能出现小于号。
   */
  var EXTERNAL_OK = INIT.canExternal === true;
  var extSeq = 0;
  var pendingExt = nullMap();

  function openExternal(url) {
    return new Promise(function (resolve, reject) {
      if (!EXTERNAL_OK) {
        reject(new Error('这一份小程序没有跳转站外的权限（要管理员在审核页里开）'));
        return;
      }
      var rid = ++extSeq;
      pendingExt[rid] = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () {
          delete pendingExt[rid];
          reject(new Error('宿主没反应，等会儿再试'));
        }, 60000),
      };
      post({ __hez: MSG_EXTERNAL, rid: rid, url: url });
    });
  }

  function onExternalResult(d) {
    var entry = pendingExt[d.rid];
    if (!entry) return;
    delete pendingExt[d.rid];
    clearTimeout(entry.timer);
    if (d.ok === true) {
      entry.resolve(true);
      return;
    }
    entry.reject(new Error(typeof d.error === 'string' ? d.error : '打不开这个网址'));
  }

  var host = window.hez || (window.hez = {});
  host.storage = api;
  host.shared = sharedApi;
  host.openExternal = openExternal;
  host.localStorageShim = shimmed;

  /* 听消息：个人存储要落盘、共享存储能用、或者这一份能跳外站时才需要 ——
     三样都没有（预览）就别听，省得给用户代码一个「你以为有人会回你」的错觉。
     （认人那一步在 onMessage 里，照旧） */
  if (PERSIST || SHARED_OK || EXTERNAL_OK) window.addEventListener('message', onMessage, false);

  if (PERSIST) {
    /*
     * targetOrigin 用 '*' 是**必须**的，不是偷懒：这个文档是不透明源（origin 是 "null"），
     * 指定任何具体源都发不出去。别"顺手修"成站点源 —— 那样一条消息都到不了宿主。
     */
    /* 盒子要走了（被卸载 / 父页面关闭）：请宿主把还没落盘的那包赶紧发出去 */
    window.addEventListener('pagehide', function () {
      if (scheduled) flushOut();
      post({ __hez: MSG_FLUSH });
    });
    /* 吼一声：宿主会把「最新长啥样」灌回来（这份文档是不是重新解析出来的它说了算） */
    post({ __hez: MSG_HELLO });
  }
})();
</script>`
}

/**
 * 把注入脚本插到用户 HTML 的**最前面**（但要在 doctype 之后）。
 *
 * 只为一件事：**别让文档掉进怪异模式**。`<!doctype html>` 之前出现任何内容
 * （哪怕一段注释）都会把浏览器踢回 quirks mode，用户的布局会莫名其妙变样 ——
 * 而这份 HTML 是他写的、我们只是借个地方放脚本。
 *
 * 顺序是「`<head>` → `<html>` → doctype → 最前面」：
 *   - 有 `<head>` 就插在它之后，解析器还没碰到用户的任何内容，我们一定先跑；
 *   - 没有 `<head>` 时插在 `<html>` 之后 —— 按解析规则那个位置的 `<script>`
 *     会落进隐含的 `<head>` 里，效果一样；
 *   - 再没有就插在 doctype 之后；连 doctype 都没有（片段、本来就是怪异模式的文档）
 *     才插在最前面。
 *
 * 正则里那串引号分支是必要的：属性值里允许出现 `>`（`<head data-x="a>b">`），
 * 用 `[^>]*` 会把它切成两半。
 */
const HEAD_TAG = /<head(?:"[^"]*"|'[^']*'|[^>"'])*>/i
const HTML_TAG = /<html(?:"[^"]*"|'[^']*'|[^>"'])*>/i
const DOCTYPE = /<!doctype(?:"[^"]*"|'[^']*'|[^>"'])*>/i

export function injectBeforeUserCode(html: string, script: string): string {
  for (const re of [HEAD_TAG, HTML_TAG, DOCTYPE]) {
    const m = re.exec(html)
    if (m) {
      const at = m.index + m[0].length
      return html.slice(0, at) + script + html.slice(at)
    }
  }
  return script + html
}
