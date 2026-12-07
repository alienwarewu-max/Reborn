/* 人生 RPG · 跨设备同步（GitHub 私有仓库当数据中转）
 *
 * 设计要点
 * - 数据存成私有仓库里的一个 data.json，手机与电脑各自用 token 读写
 * - events 是 append-only 的事实源 → 合并时按 id 取并集，两端打卡记录都不丢
 * - 配置类字段整块取「最后修改」的一侧（见 store.mergeStates）
 * - 本地永远先写盘，网络只是补齐/上传；断网照样能打卡，联网后自动补推
 * - token 只存在本机 localStorage 的独立 key 里，不进 state、不进导出备份
 */
(function (root) {
  'use strict';

  var store = root.RPG && root.RPG.store;
  var CFG_KEY = 'reborn.sync.v1';
  var META_KEY = 'reborn.sync.meta.v1';
  var DEFAULT_PATH = 'data.json';
  var API = 'https://api.github.com';
  var PUSH_DELAY = 2500;          // 本地改动后延迟推送，避免连续操作打成多次提交
  var TIMEOUT = 15000;
  var CONFLICT_RETRY = 4;         // 409/422 冲突重试次数：同时写是常态，不是故障
  var RETRY_BASE = 200;           // 退避基数（毫秒），实际间隔 = base*2^n + 随机抖动
  var LOCK_KEY = 'reborn.sync.lock.v1';
  var LOCK_TTL = 8000;            // 同设备另一页面正在写时，等它写完再上，别并行去撞

  var cfg = null;                 // { owner, repo, branch, path, token }
  var meta = { sha: null, lastSyncAt: 0, lastError: null, lastErrorAt: 0, lastConflictAt: 0 };
  var runtime = {
    busy: false, queued: false, pendingPush: false,
    timer: null, retryTimer: null, lastDoneAt: 0, started: false,
    attempt: 0, retryCount: 0, log: []
  };
  var ctxId = 'c' + Math.random().toString(36).slice(2, 8);   // 本次页面加载的身份
  var listeners = [];

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  function rand(span) {
    return Math.floor(Math.random() * (span || 1));
  }
  function isConflict(err) {
    return !!err && (err.status === 409 || err.status === 422);
  }
  // 同步日志：留给面板看，出问题时不用猜
  function log(kind, msg) {
    runtime.log.push({ t: Date.now(), kind: kind, msg: msg || '' });
    if (runtime.log.length > 40) runtime.log.shift();
  }
  function hhmmss(ts) {
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  /* ---------- 本地存储 ---------- */

  function hasLS() {
    try { return typeof localStorage !== 'undefined' && localStorage; } catch (e) { return false; }
  }

  function readJson(key) {
    if (!hasLS()) return null;
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeJson(key, val) {
    if (!hasLS()) return;
    try {
      if (val === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* 配额满时静默：同步配置丢了比页面崩了好 */ }
  }

  function loadCfg() {
    if (cfg) return cfg;
    var c = readJson(CFG_KEY);
    if (c && c.owner && c.repo && c.token) cfg = c;
    return cfg;
  }

  function loadMeta() {
    var m = readJson(META_KEY);
    if (m && typeof m === 'object') {
      meta.sha = m.sha || null;
      meta.lastSyncAt = m.lastSyncAt || 0;
      meta.lastError = m.lastError || null;
      meta.lastErrorAt = m.lastErrorAt || 0;
      meta.lastConflictAt = m.lastConflictAt || 0;
    }
    return meta;
  }

  function saveMeta() { writeJson(META_KEY, meta); }

  /* ---------- 对外状态 ---------- */

  function emit() {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](getStatus()); } catch (e) { /* 忽略订阅方异常 */ }
    }
  }

  function onStatus(fn) {
    if (typeof fn === 'function') listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  function getStatus() {
    var c = loadCfg();
    loadMeta();
    var state = 'idle';
    var conflictRecent = meta.lastConflictAt && (Date.now() - meta.lastConflictAt) < 90000;
    if (!c) state = 'off';
    else if (runtime.busy) state = 'syncing';
    else if (meta.lastError) state = 'error';
    else if (conflictRecent) state = 'conflict';   // 打得火热的错峰期，不算失败
    else if (runtime.pendingPush) state = 'pending';
    return {
      state: state,
      configured: !!c,
      owner: c ? c.owner : '',
      repo: c ? c.repo : '',
      branch: c ? (c.branch || 'main') : 'main',
      path: c ? (c.path || DEFAULT_PATH) : DEFAULT_PATH,
      lastSyncAt: meta.lastSyncAt,
      lastError: meta.lastError,
      pendingPush: runtime.pendingPush,
      attempt: runtime.attempt,
      retryCount: runtime.retryCount,
      log: runtime.log
    };
  }

  function describe(s) {
    if (s.state === 'off') return '未开启同步';
    if (s.state === 'syncing') return s.attempt ? '重试中 ' + s.attempt + '/4' : '同步中…';
    if (s.state === 'error') return '同步失败：' + (s.lastError || '未知原因');
    if (s.state === 'conflict') return '正在合并两端更新…';
    if (s.state === 'pending') return '待上传';
    if (!s.lastSyncAt) return '等待首次同步';
    return '已同步 · ' + hhmm(s.lastSyncAt);
  }

  function hhmm(ts) {
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- GitHub API ---------- */

  function contentsUrl(c, withRef) {
    var p = (c.path || DEFAULT_PATH).replace(/^\//, '');
    var url = API + '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) +
      '/contents/' + p.split('/').map(encodeURIComponent).join('/');
    return withRef ? url + '?ref=' + encodeURIComponent(c.branch || 'main') : url;
  }

  function headers(c) {
    return {
      Authorization: 'Bearer ' + c.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('请求超时，检查网络'));
      }, TIMEOUT);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  function request(url, opts) {
    return withTimeout(fetch(url, opts).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
        return { status: res.status, ok: res.ok, body: body };
      });
    }));
  }

  // 把 HTTP 状态翻译成用户能看懂的话
  function explain(res) {
    if (res.status === 401) return 'token 无效或已过期，请重新生成';
    if (res.status === 403) return '没有权限（token 可能未勾选 Contents: Read and write）';
    if (res.status === 404) return '找不到仓库或文件：确认仓库名，且 token 已授权该仓库';
    if (res.status === 409 || res.status === 422) return '云端已被另一个设备更新，正在重试';
    if (res.status === 429) return '请求太频繁，稍后再试';
    if (res.body && res.body.message) return res.body.message;
    return 'HTTP ' + res.status;
  }

  function b64encode(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64decode(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // 读云端：返回 { state|null, sha }
  function fetchRemote(c) {
    return request(contentsUrl(c, true), { headers: headers(c) }).then(function (res) {
      if (res.status === 404) return { state: null, sha: null, empty: true };
      if (!res.ok) { var err = new Error(explain(res)); err.status = res.status; throw err; }
      var raw = b64decode(res.body && res.body.content);
      var parsed;
      try { parsed = JSON.parse(raw); } catch (e) {
        var e2 = new Error('云端文件不是合法 JSON'); e2.status = 500; throw e2;
      }
      var data = parsed && parsed.data ? parsed.data : parsed;
      if (!data || !Array.isArray(data.events)) {
        var e3 = new Error('云端数据结构不认识（缺少 events）'); e3.status = 500; throw e3;
      }
      return { state: data, sha: res.body.sha, empty: false };
    });
  }

  function writeRemote(c, state, sha, note) {
    var payload = {
      app: 'reborn-life-rpg',
      syncedAt: new Date().toISOString(),
      version: state.version,
      data: state
    };
    var body = {
      message: note || ('同步打卡数据 ' + new Date().toISOString().slice(0, 16).replace('T', ' ')),
      content: b64encode(JSON.stringify(payload, null, 1)),
      branch: c.branch || 'main'
    };
    if (sha) body.sha = sha;
    return request(contentsUrl(c, false), {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers(c)),
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) { var err = new Error(explain(res)); err.status = res.status; throw err; }
      return { sha: res.body && res.body.content ? res.body.content.sha : null };
    });
  }

  /* ---------- 同设备写入锁 ---------- */

  // 打卡页与后台页共用 localStorage，两个页面同时上传必然互相顶掉（409）。
  // 拿一个带 TTL 的轻量锁，谁先拿谁写，另一个等它写完再上。
  function acquireLock() {
    var now = Date.now();
    var cur = readJson(LOCK_KEY);
    if (cur && cur.owner !== ctxId && cur.until > now) return false;
    writeJson(LOCK_KEY, { owner: ctxId, until: now + LOCK_TTL });
    // 读-写不是原子的：写完立刻回读确认，被另一个页面抢了就认输
    var check = readJson(LOCK_KEY);
    return !!(check && check.owner === ctxId);
  }
  function releaseLock() {
    var cur = readJson(LOCK_KEY);
    if (cur && cur.owner === ctxId) writeJson(LOCK_KEY, null);
  }

  /* ---------- 同步主流程 ---------- */

  // 一次完整往返：拉云端 → 合并入本地 → 必要时推回。冲突（409/422）指数退避重试
  function roundtrip(attempt, lockWait) {
    var c = loadCfg();
    if (!c) return Promise.resolve({ ok: false, reason: 'not-configured' });
    attempt = attempt || 0;
    lockWait = lockWait || 0;

    return fetchRemote(c).then(function (remote) {
      var local = store.getState();
      var merged, needPush;

      if (!remote.state) {
        merged = local;                       // 云端还是空的：把本地整份推上去
        needPush = true;
      } else {
        var m = store.mergeStates(local, remote.state);
        merged = m.state;

        // 内容真的不一样才写：按内容比对，而不是只数事件条数，
        // 免得一份「等价但字段顺序不同」的数据被反复重传
        needPush = JSON.stringify(merged) !== JSON.stringify(remote.state);

        // 合并结果一律落回本地：否则「本地有新打卡 + 云端有新配置」时，推上去的那份和本地不一致，
        // 下一次同步又会判成有差异，两台设备来回推个没完
        if (JSON.stringify(local) !== JSON.stringify(merged)) store.applyMerged(merged);
      }

      if (!needPush) {
        meta.sha = remote.sha; saveMeta();
        return { ok: true, pushed: false, events: merged.events.length };
      }

      // 同设备另一个页面正在写 → 等它 300~700ms 再来（最多等 6 轮，锁过期就强上）
      if (!acquireLock() && lockWait < 6) {
        log('wait', '本机另一页面正在上传，稍等');
        return wait(300 + rand(400)).then(function () {
          return roundtrip(attempt, lockWait + 1);
        });
      }

      return writeRemote(c, merged, remote.sha).then(function (w) {
        releaseLock();
        meta.sha = w.sha || remote.sha; saveMeta();
        return { ok: true, pushed: true, events: merged.events.length };
      }, function (err) {
        releaseLock();
        // 云端被另一台设备抢先写过：退避 + 随机抖动后再拉一次重合并
        // 抖动是关键 —— 两台设备若同时失败、同时立刻重试，只会一次次撞在一起
        if (isConflict(err) && attempt < CONFLICT_RETRY) {
          log('conflict', '写冲突，第 ' + (attempt + 1) + ' 次重试');
          runtime.attempt = attempt + 1;
          emit();
          var ms = RETRY_BASE * Math.pow(2, attempt) + rand(300);
          return wait(ms).then(function () {
            return roundtrip(attempt + 1, lockWait);
          });
        }
        throw err;
      });
    });
  }

  function syncNow(opts) {
    var c = loadCfg();
    if (!c) return Promise.resolve({ ok: false, reason: 'not-configured' });
    if (runtime.busy) {
      runtime.queued = true;
      return Promise.resolve({ ok: false, reason: 'busy' });
    }
    runtime.busy = true;
    runtime.pendingPush = false;
    runtime.attempt = 0;
    emit();

    return roundtrip(0, 0).then(function (res) {
      meta.lastSyncAt = Date.now();
      meta.lastError = null;
      meta.lastErrorAt = 0;
      meta.lastConflictAt = 0;
      runtime.retryCount = 0;
      runtime.attempt = 0;
      saveMeta();
      log('ok', res.pushed ? '已上传' : '已是最新');
      return res;
    }, function (err) {
      if (isConflict(err)) {
        // 冲突不是故障：静默错峰重试，不弹红色错误吓人
        meta.lastError = null;
        meta.lastErrorAt = 0;
        meta.lastConflictAt = Date.now();
        saveMeta();
        runtime.pendingPush = true;
        runtime.retryCount++;
        log('pending', '冲突未解，安排后台重试 #' + runtime.retryCount);
        scheduleRetry();
        throw err;
      }
      meta.lastError = err && err.message ? err.message : '同步失败';
      meta.lastErrorAt = Date.now();
      saveMeta();
      // 网络类失败保留待上传标记，联网后自动补
      runtime.pendingPush = true;
      log('error', meta.lastError);
      throw err;
    }).then(function (res) {
      runtime.busy = false;
      runtime.lastDoneAt = Date.now();
      emit();
      if (runtime.queued) { runtime.queued = false; return syncNow({ force: true }); }
      return res;
    }, function (err) {
      runtime.busy = false;
      runtime.lastDoneAt = Date.now();
      emit();
      if (runtime.queued) { runtime.queued = false; setTimeout(function () { syncNow(); }, 1200 + rand(1200)); }
      return {
        ok: false,
        reason: isConflict(err) ? 'conflict' : 'error',
        error: err && err.message ? err.message : String(err)
      };
    });
  }

  // 冲突后过一会儿自己再来：1~2.5 秒内就再试一次，别让用户干等
  function scheduleRetry() {
    if (runtime.retryTimer) return;
    runtime.retryTimer = setTimeout(function () {
      runtime.retryTimer = null;
      syncNow().catch(function () { /* 状态里已有记录 */ });
    }, 1000 + rand(1500));
  }

  // 自动触发（切回页面 / 窗口聚焦 / 恢复网络）：1.2 秒内只跑一次，
  // visibilitychange 与 focus 常常前后脚一起触发，别把两台设备打成对撞
  function syncAuto() {
    if (!loadCfg()) return Promise.resolve({ ok: false, reason: 'not-configured' });
    if (runtime.busy || (runtime.lastDoneAt && (Date.now() - runtime.lastDoneAt) < 1200)) {
      return Promise.resolve({ ok: false, reason: 'throttled' });
    }
    return syncNow();
  }

  /* ---------- 自动触发 ---------- */

  function scheduleSync(delay) {
    if (!loadCfg()) return;
    runtime.pendingPush = true;
    if (runtime.timer) clearTimeout(runtime.timer);
    // 默认延迟加随机抖动：两台设备改完东西都等 2.5 秒再推，就会准时撞车
    var ms = delay == null ? (PUSH_DELAY + rand(1200)) : delay;
    runtime.timer = setTimeout(function () {
      runtime.timer = null;
      syncNow().catch(function () { /* 已在状态里记录 */ });
    }, ms);
    emit();
  }

  function start() {
    if (runtime.started) return;
    runtime.started = true;
    loadCfg(); loadMeta();

    // 本地任何改动（打卡/改任务/兑换）都排一次推送
    if (store && store.onChange) store.onChange(function () { scheduleSync(); });

    // 回到页面就补一次，覆盖「在手机上打完卡切回来」的场景
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) setTimeout(function () { syncAuto().catch(function () {}); }, rand(600));
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', function () {
          setTimeout(function () { syncAuto().catch(function () {}); }, rand(600));
        });
        window.addEventListener('online', function () { scheduleSync(300 + rand(700)); });
      }
    }

    if (loadCfg()) setTimeout(function () { syncAuto().catch(function () {}); }, 600 + rand(600));
  }

  /* ---------- 配置读写 ---------- */

  function parseRepoInput(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    // 支持 owner/repo、完整网址、带 .git 后缀
    t = t.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    var m = t.match(/^([^\/\s]+)\/([^\/\s]+)$/);
    if (!m) return null;
    return { owner: m[1], repo: m[2] };
  }

  // 启用前先验一次权限，避免存下一个用不了配置
  function configure(input) {
    var repo = parseRepoInput(input.repo);
    if (!repo) return Promise.resolve({ ok: false, reason: 'bad-repo', message: '仓库要写成 用户名/仓库名 的形式' });
    var token = String(input.token || '').trim();
    if (!token) return Promise.resolve({ ok: false, reason: 'no-token', message: '请填写 token' });
    if (token.length < 20) return Promise.resolve({ ok: false, reason: 'bad-token', message: 'token 看起来不完整' });

    var c = {
      owner: repo.owner, repo: repo.repo,
      branch: String(input.branch || 'main').trim() || 'main',
      path: String(input.path || DEFAULT_PATH).trim() || DEFAULT_PATH,
      token: token
    };

    return request(API + '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo), { headers: headers(c) })
      .then(function (res) {
        if (!res.ok) return { ok: false, reason: 'probe-failed', message: explain(res) };
        var isPrivate = res.body && res.body.private;
        cfg = c;
        writeJson(CFG_KEY, c);
        meta = { sha: null, lastSyncAt: 0, lastError: null, lastErrorAt: 0, lastConflictAt: 0 };
        runtime.lastDoneAt = 0;
        saveMeta();
        emit();
        return { ok: true, private: !!isPrivate };
      }, function (err) {
        return { ok: false, reason: 'network', message: '连不上 GitHub：' + err.message };
      });
  }

  function disconnect() {
    cfg = null;
    writeJson(CFG_KEY, null);
    writeJson(META_KEY, null);
    meta = { sha: null, lastSyncAt: 0, lastError: null, lastErrorAt: 0, lastConflictAt: 0 };
    if (runtime.timer) { clearTimeout(runtime.timer); runtime.timer = null; }
    if (runtime.retryTimer) { clearTimeout(runtime.retryTimer); runtime.retryTimer = null; }
    runtime.pendingPush = false;
    emit();
  }

  var api = {
    CFG_KEY: CFG_KEY,
    start: start,
    onStatus: onStatus,
    getStatus: getStatus,
    describe: describe,
    syncNow: syncNow,
    scheduleSync: scheduleSync,
    configure: configure,
    disconnect: disconnect,
    parseRepoInput: parseRepoInput,
    getLog: function () { return runtime.log.slice(); },
    logText: function () {
      return runtime.log.map(function (x) { return hhmmss(x.t) + '  ' + x.msg; });
    },
    // 供测试使用
    _internal: { fetchRemote: fetchRemote, writeRemote: writeRemote, b64encode: b64encode, b64decode: b64decode, explain: explain }
  };

  root.RPG = root.RPG || {};
  root.RPG.sync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
