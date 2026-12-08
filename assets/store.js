/* 人生 RPG · 状态层
 * 唯一事实源 events[]，累计值全部由 rules.recompute() 派生，不落盘冗余总数。
 * 全局挂载：RPG.store
 */
(function (root) {
  'use strict';

  var rules = (root.RPG && root.RPG.rules) || (typeof require !== 'undefined' ? require('./rules.js') : null);
  var seed = (root.RPG && root.RPG.seed) || (typeof require !== 'undefined' ? require('./seed.js') : null);

  var STORAGE_KEY = 'reborn.life-rpg.v1';
  var BACKUP_KEY = STORAGE_KEY + '.backup-before-v2';
  var DATA_VERSION = 2;          // 等级改 Lv.0 起步 + 任务生效区间，旧数据口径不对，重置
  var memoryRaw = null;          // 无 localStorage 环境（Node / 隐私模式）的兜底
  var S = null;

  /* ---------- 存储 ---------- */

  function hasLS() {
    try { return typeof localStorage !== 'undefined' && localStorage; } catch (e) { return false; }
  }

  function readRaw() {
    if (hasLS()) { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } }
    return memoryRaw;
  }

  function writeRaw(text) {
    if (hasLS()) {
      try { localStorage.setItem(STORAGE_KEY, text); return { ok: true }; }
      catch (e) { return { ok: false, error: e.message || 'write-failed' }; }
    }
    memoryRaw = text;
    return { ok: true, memoryOnly: true };
  }

  var saveListeners = [];
  var muteEmit = 0;      // >0 时不广播变更：合并远端数据落盘若触发推送，会形成同步回环

  // 任何写入落盘后触发，供同步模块做防抖推送
  function onChange(fn) {
    if (typeof fn === 'function') saveListeners.push(fn);
  }

  function emitChange() {
    if (muteEmit > 0) return;
    for (var i = 0; i < saveListeners.length; i++) {
      try { saveListeners[i](); } catch (e) { /* 监听器异常不能连累存盘 */ }
    }
  }

  function save() {
    var text;
    try { text = JSON.stringify(S); } catch (e) { return { ok: false, error: 'serialize-failed' }; }
    var res = writeRaw(text);
    if (res.ok) emitChange();
    return res;
  }

  // 配置类写操作：先打时间戳，跨设备合并时据此判断谁的配置更新
  function saveConfig() {
    S.configUpdatedAt = Date.now();
    return save();
  }

  /* ---------- 跨设备合并 ---------- */

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /**
   * 合并两台设备的同一份数据。
   * - events 是 append-only 的事实源，按 id 取并集 → 两端打卡都不丢
   * - 配置类字段（任务/分类/属性/心愿/设置）整体取 configUpdatedAt 较大的一侧
   *   （v1 数据没有该字段时视为 0，旧数据不会反过来盖掉新配置）
   */
  function mergeStates(local, remote) {
    var a = local || {}, b = remote || {};
    var aAt = Number(a.configUpdatedAt) || 0;
    var bAt = Number(b.configUpdatedAt) || 0;
    var configSrc = bAt > aAt ? 'remote' : 'local';
    var merged = clone(configSrc === 'remote' ? b : a);

    var seen = {}, events = [];
    function take(list) {
      (Array.isArray(list) ? list : []).forEach(function (e) {
        if (!e || !e.id || seen[e.id]) return;
        seen[e.id] = 1;
        events.push(e);
      });
    }
    take(a.events);        // 先本地后远端：同 id 保留本地那条（事件本身不可变，谁先都等价）
    take(b.events);
    events.sort(function (x, y) {
      var tx = String(x.ts || ''), ty = String(y.ts || '');
      if (tx !== ty) return tx < ty ? -1 : 1;
      return String(x.id) < String(y.id) ? -1 : 1;
    });

    var localIds = {};
    (Array.isArray(a.events) ? a.events : []).forEach(function (e) { if (e && e.id) localIds[e.id] = 1; });

    merged.events = events;
    merged.configUpdatedAt = Math.max(aAt, bAt);
    merged.version = a.version || b.version || merged.version;

    return {
      state: merged,
      configSrc: configSrc,
      remoteOnlyEvents: events.filter(function (e) { return !localIds[e.id]; }).length,
      localEventCount: (Array.isArray(a.events) ? a.events.length : 0),
      remoteEventCount: (Array.isArray(b.events) ? b.events.length : 0),
      mergedEventCount: events.length
    };
  }

  // 合并结果落盘（不再打配置时间戳，避免无意义地把自己标成「更新」）
  function applyMerged(next) {
    if (!isUsable(next)) return { ok: false, reason: 'bad-shape' };
    muteEmit++;
    try {
      S = next;
      return save();
    } finally {
      muteEmit--;
    }
  }

  function init(now) {
    if (S) return S;
    var raw = readRaw();
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (isUsable(parsed) && parsed.version === DATA_VERSION) { S = parsed; return S; }
        // 旧版本：先留一份原始快照再重建，避免规则升级把用户记录直接抹掉且无从找回
        if (isUsable(parsed)) {
          try { if (hasLS()) localStorage.setItem(BACKUP_KEY, raw); } catch (e) { /* 配额满就算了 */ }
        }
      } catch (e) { /* 坏数据走重建 */ }
    }
    S = seed.createState(now || new Date());
    save();
    return S;
  }

  function isUsable(o) {
    return !!o && typeof o === 'object' &&
      Array.isArray(o.attributes) && Array.isArray(o.habits) && Array.isArray(o.events);
  }

  function reset(now) {
    S = seed.createState(now || new Date());
    saveConfig();
    return S;
  }

  /* ---------- 小工具 ---------- */

  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function stamp(now) { return (now ? new Date(now) : new Date()).toISOString(); }
  function findHabit(id) {
    for (var i = 0; i < S.habits.length; i++) if (S.habits[i].id === id) return S.habits[i];
    return null;
  }
  function findWish(id) {
    for (var i = 0; i < S.wishes.length; i++) if (S.wishes[i].id === id) return S.wishes[i];
    return null;
  }
  function findAttr(id) {
    for (var i = 0; i < S.attributes.length; i++) if (S.attributes[i].id === id) return S.attributes[i];
    return null;
  }
  function findCategory(id) {
    for (var i = 0; i < S.categories.length; i++) if (S.categories[i].id === id) return S.categories[i];
    return null;
  }
  function hasLevelUp(attrId, level) {
    return S.events.some(function (e) {
      return e.type === 'levelup' && e.attrId === attrId && e.level === level;
    });
  }
  function periodKeyOf(habit, dayKey) {
    return rules.getPeriodKey(dayKey, habit.recurrence || { type: 'daily' });
  }

  /* ---------- 读取 ---------- */

  function getState() { init(); return S; }

  function getDerived(now) {
    init(now);
    return rules.recompute(S, rules.getDayKey(now || new Date()));
  }

  function getToday(now) {
    init(now);
    return rules.getTodayList(S, rules.getDayKey(now || new Date()));
  }

  function getSprint(now) {
    init(now);
    return rules.calcSprint(S, rules.getDayKey(now || new Date()));
  }

  /* ---------- 打卡 / 撤销 ---------- */

  function checkin(habitId, now) {
    init(now);
    var at = now || new Date();
    var dayKey = rules.getDayKey(at);
    var h = findHabit(habitId);
    if (!h) return { ok: false, reason: 'no-habit' };
    if (!h.enabled) return { ok: false, reason: 'disabled' };
    if (!rules.inActiveRange(h, dayKey)) return { ok: false, reason: 'inactive' };

    var pk = periodKeyOf(h, dayKey);
    if (rules.isChecked(S, h.id, pk)) return { ok: false, reason: 'already' };

    // 未到建议日不让打：提前刷分会让「每周三」这类配置失去意义
    // 例外：设了生效区间的任务区间最优先，区间内本周期任意一天可打
    var win = rules.checkinWindow(dayKey, h.recurrence || { type: 'daily' }, h);
    if (win.locked) return { ok: false, reason: 'locked', openFrom: win.openFrom };

    var beforeLevel = rules.levelFromXp(rules.attrTotalXp(S, h.attrId)).level;
    var streak = rules.streakDays(S, dayKey);
    var factor = rules.bonusFactor(streak, S.settings.streakBonus);
    var xp = rules.applyBonus(h.xp, factor);
    var coins = rules.checkinCoins(xp, S.settings.coinPerCheckin);

    S.events.push({
      id: newId('e'), ts: stamp(at), day: dayKey, periodKey: pk,
      type: 'checkin', habitId: h.id, attrId: h.attrId, xp: xp, coins: coins
    });

    var afterLevel = rules.levelFromXp(rules.attrTotalXp(S, h.attrId)).level;
    var levelUps = [];
    for (var lv = beforeLevel + 1; lv <= afterLevel; lv++) {
      if (hasLevelUp(h.attrId, lv)) continue;              // 同一等级只发一次，防刷币
      var lc = rules.levelUpCoins(lv);
      S.events.push({
        id: newId('e'), ts: stamp(at), day: dayKey,
        type: 'levelup', attrId: h.attrId, level: lv, coins: lc
      });
      levelUps.push({ level: lv, coins: lc });
    }

    var saved = save();
    return {
      ok: true, xp: xp, coins: coins, factor: factor, streak: streak,
      levelUps: levelUps, dayKey: dayKey, periodKey: pk, saved: saved.ok
    };
  }

  function uncheck(habitId, now) {
    init(now);
    var at = now || new Date();
    var dayKey = rules.getDayKey(at);
    var h = findHabit(habitId);
    if (!h) return { ok: false, reason: 'no-habit' };

    var pk = periodKeyOf(h, dayKey);
    var target = null;
    for (var i = S.events.length - 1; i >= 0; i--) {
      var e = S.events[i];
      if (e.habitId === h.id && e.periodKey === pk && (e.type === 'checkin' || e.type === 'uncheck')) { target = e; break; }
    }
    if (!target || target.type !== 'checkin') return { ok: false, reason: 'not-checked' };
    if (target.day !== dayKey) return { ok: false, reason: 'expired' };   // 只能撤当天的

    S.events.push({
      id: newId('e'), ts: stamp(at), day: dayKey, periodKey: pk,
      type: 'uncheck', habitId: h.id, attrId: h.attrId, xp: target.xp, coins: target.coins
    });

    var saved = save();
    return { ok: true, revertedXp: target.xp, revertedCoins: target.coins, saved: saved.ok };
  }

  /* ---------- 心愿 ---------- */

  function wishCost(wish) { return Math.round((wish.priceYuan || 0) * 10); }

  function redeem(wishId, now) {
    init(now);
    var at = now || new Date();
    var w = findWish(wishId);
    if (!w) return { ok: false, reason: 'no-wish' };
    if (w.redeemedAt) return { ok: false, reason: 'redeemed' };
    var cost = wishCost(w);
    var coins = getDerived(at).coins;
    if (coins < cost) return { ok: false, reason: 'not-enough', coins: coins, cost: cost };

    S.events.push({ id: newId('e'), ts: stamp(at), day: rules.getDayKey(at), type: 'redeem', wishId: w.id, coins: cost });
    w.redeemedAt = rules.getDayKey(at);
    var saved = saveConfig();
    return { ok: true, cost: cost, coins: coins - cost, saved: saved.ok };
  }

  function addWish(draft) {
    init();
    if (!draft || !String(draft.title || '').trim()) return { ok: false, reason: 'empty-title' };
    var price = Number(draft.priceYuan);
    if (!isFinite(price) || price <= 0) return { ok: false, reason: 'bad-price' };
    var w = {
      id: newId('w'), title: String(draft.title).trim(), priceYuan: price,
      icon: draft.icon || '🎁', createdAt: rules.getDayKey(new Date()), redeemedAt: null
    };
    S.wishes.push(w);
    saveConfig();
    return { ok: true, wish: w };
  }

  function removeWish(wishId) {
    init();
    var w = findWish(wishId);
    if (!w) return { ok: false, reason: 'no-wish' };
    if (w.redeemedAt) return { ok: false, reason: 'redeemed' };
    S.wishes = S.wishes.filter(function (x) { return x.id !== wishId; });
    saveConfig();
    return { ok: true };
  }

  /* ---------- 任务与分类 ---------- */

  // 生效区间：为空表示永久生效；区间反了就判非法
  function normalizeRange(draft) {
    var out = { activeFrom: null, activeTo: null };
    if (!draft) return out;
    if (rules.isValidDayKey(draft.activeFrom)) out.activeFrom = draft.activeFrom;
    if (rules.isValidDayKey(draft.activeTo)) out.activeTo = draft.activeTo;
    if (out.activeFrom && out.activeTo && out.activeFrom > out.activeTo) return null;
    return out;
  }

  function normalizeRecurrence(rec) {
    var out = { type: 'daily', weekdays: [], monthDay: null, yearMonth: null, yearDay: null };
    if (!rec) return out;
    if (['daily', 'weekly', 'monthly', 'yearly'].indexOf(rec.type) >= 0) out.type = rec.type;
    if (out.type === 'weekly') {
      var wd = Array.isArray(rec.weekdays) ? rec.weekdays : [];
      out.weekdays = wd.map(Number).filter(function (n) { return n >= 1 && n <= 7; })
        .filter(function (n, i, arr) { return arr.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
    }
    if (out.type === 'monthly') {
      var md = Number(rec.monthDay);
      out.monthDay = (md >= 1 && md <= 31) ? md : 1;
    }
    if (out.type === 'yearly') {
      var m = Number(rec.yearMonth), d = Number(rec.yearDay);
      out.yearMonth = (m >= 1 && m <= 12) ? m : 1;
      out.yearDay = (d >= 1 && d <= 31) ? d : 1;
    }
    return out;
  }

  function addHabit(draft) {
    init();
    if (!draft || !String(draft.title || '').trim()) return { ok: false, reason: 'empty-title' };
    var xp = Number(draft.xp);
    if (!isFinite(xp) || xp <= 0) return { ok: false, reason: 'bad-xp' };
    var attr = S.attributes.some(function (a) { return a.id === draft.attrId; });
    if (!attr) return { ok: false, reason: 'bad-attr' };

    var order = S.habits.reduce(function (m, h) { return Math.max(m, h.order || 0); }, 0) + 1;
    var range = normalizeRange(draft);
    if (!range) return { ok: false, reason: 'bad-range' };
    var h = {
      id: newId('h'),
      attrId: draft.attrId,
      categoryId: draft.categoryId || null,
      title: String(draft.title).trim(),
      xp: Math.round(xp),
      order: order,
      enabled: true,
      icon: String(draft.icon || '').trim() || '📌',
      activeFrom: range.activeFrom,
      activeTo: range.activeTo,
      createdAt: rules.getDayKey(new Date()),
      recurrence: normalizeRecurrence(draft.recurrence)
    };
    S.habits.push(h);
    saveConfig();
    return { ok: true, habit: h };
  }

  function updateHabit(habitId, patch) {
    init();
    var h = findHabit(habitId);
    if (!h) return { ok: false, reason: 'no-habit' };
    if (patch.title !== undefined) {
      if (!String(patch.title).trim()) return { ok: false, reason: 'empty-title' };
      h.title = String(patch.title).trim();
    }
    if (patch.xp !== undefined) {
      var xp = Number(patch.xp);
      if (!isFinite(xp) || xp <= 0) return { ok: false, reason: 'bad-xp' };
      h.xp = Math.round(xp);
    }
    if (patch.attrId !== undefined) h.attrId = patch.attrId;
    if (patch.categoryId !== undefined) h.categoryId = patch.categoryId || null;
    if (patch.icon !== undefined) h.icon = String(patch.icon || '').trim() || h.icon;
    if (patch.recurrence !== undefined) h.recurrence = normalizeRecurrence(patch.recurrence);
    if (patch.activeFrom !== undefined || patch.activeTo !== undefined) {
      var range = normalizeRange({
        activeFrom: patch.activeFrom !== undefined ? patch.activeFrom : h.activeFrom,
        activeTo: patch.activeTo !== undefined ? patch.activeTo : h.activeTo
      });
      if (!range) return { ok: false, reason: 'bad-range' };
      h.activeFrom = range.activeFrom;
      h.activeTo = range.activeTo;
    }
    saveConfig();
    return { ok: true, habit: h };
  }

  function setHabitEnabled(habitId, enabled) {
    init();
    var h = findHabit(habitId);
    if (!h) return { ok: false, reason: 'no-habit' };
    h.enabled = !!enabled;
    saveConfig();
    return { ok: true };
  }

  function moveHabit(habitId, dir) {
    init();
    var list = S.habits.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var i = list.findIndex(function (h) { return h.id === habitId; });
    if (i < 0) return { ok: false, reason: 'no-habit' };
    var j = i + (dir > 0 ? 1 : -1);
    if (j < 0 || j >= list.length) return { ok: false, reason: 'edge' };
    var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    list.forEach(function (h, idx) { h.order = idx + 1; });
    saveConfig();
    return { ok: true };
  }

  function removeHabit(habitId) {
    init();
    var used = S.events.some(function (e) { return e.habitId === habitId; });
    if (used) return { ok: false, reason: 'has-history' };  // 有历史只能停用
    S.habits = S.habits.filter(function (h) { return h.id !== habitId; });
    saveConfig();
    return { ok: true };
  }

  function addCategory(attrId, name) {
    init();
    var label = String(name || '').trim();
    if (!label) return { ok: false, reason: 'empty-name' };
    if (!findAttr(attrId)) return { ok: false, reason: 'bad-attr' };
    // 同一属性下同名分类视为已存在，避免下拉里出现两条一样的
    var dup = S.categories.some(function (c) { return c.attrId === attrId && c.name === label; });
    if (dup) return { ok: false, reason: 'duplicate' };
    var c = { id: newId('c'), attrId: attrId, name: label };
    S.categories.push(c);
    saveConfig();
    return { ok: true, category: c };
  }

  function updateCategory(categoryId, patch) {
    init();
    var c = findCategory(categoryId);
    if (!c) return { ok: false, reason: 'no-category' };
    if (patch.name !== undefined) {
      var label = String(patch.name || '').trim();
      if (!label) return { ok: false, reason: 'empty-name' };
      var dup = S.categories.some(function (x) { return x.id !== c.id && x.attrId === c.attrId && x.name === label; });
      if (dup) return { ok: false, reason: 'duplicate' };
      c.name = label;
    }
    // 故意不支持跨属性迁移：历史事件按当时的 attrId 归集，改了会让同一分类的旧账落在别的属性下
    saveConfig();
    return { ok: true, category: c };
  }

  function removeCategory(categoryId) {
    init();
    S.categories = S.categories.filter(function (c) { return c.id !== categoryId; });
    S.habits.forEach(function (h) { if (h.categoryId === categoryId) h.categoryId = null; });
    saveConfig();
    return { ok: true };
  }

  function categoriesOf(attrId) {
    init();
    return S.categories.filter(function (c) { return c.attrId === attrId; });
  }

  function habitsOf(attrId) {
    init();
    return S.habits.filter(function (h) { return h.attrId === attrId; });
  }

  /* ---------- 玩家（头像 / 名称） ---------- */

  // 头像存成 dataURL 直接进 localStorage；超过 400KB 拒绝，避免撑爆 5MB 配额
  var AVATAR_MAX = 400000;
  var NAME_MAX = 12;

  function updatePlayer(patch) {
    init();
    if (!S.player) S.player = { name: '玩家', createdAt: rules.getDayKey(new Date()), avatar: null };
    if (!patch) return { ok: true, player: S.player };

    if (patch.name !== undefined) {
      var n = String(patch.name || '').trim();
      if (!n) return { ok: false, reason: 'empty-name' };
      S.player.name = n.slice(0, NAME_MAX);
    }
    if (patch.avatar !== undefined) {
      if (patch.avatar === null || patch.avatar === '') {
        S.player.avatar = null;
      } else {
        var av = String(patch.avatar);
        if (av.slice(0, 5) !== 'data:') return { ok: false, reason: 'bad-avatar' };
        if (av.length > AVATAR_MAX) return { ok: false, reason: 'avatar-too-large' };
        S.player.avatar = av;
      }
    }
    saveConfig();
    return { ok: true, player: S.player };
  }

  /* ---------- 属性 ---------- */

  function updateAttribute(attrId, patch) {
    init();
    var a = findAttr(attrId);
    if (!a) return { ok: false, reason: 'no-attr' };
    if (patch.name !== undefined) {
      var name = String(patch.name || '').trim();
      if (!name) return { ok: false, reason: 'empty-name' };
      a.name = name;
    }
    if (patch.icon !== undefined) a.icon = String(patch.icon || '').trim() || a.icon;
    if (patch.tag !== undefined) a.tag = String(patch.tag || '').trim();
    if (patch.color !== undefined) {
      var color = String(patch.color || '').trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { ok: false, reason: 'bad-color' };
      a.color = color.toLowerCase();
    }
    saveConfig();
    return { ok: true, attribute: a };
  }

  function addAttribute(draft) {
    init();
    var name = String((draft && draft.name) || '').trim();
    if (!name) return { ok: false, reason: 'empty-name' };
    var color = String((draft && draft.color) || '#38bdf8').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { ok: false, reason: 'bad-color' };
    var a = {
      id: newId('attr'),
      name: name,
      icon: String((draft && draft.icon) || '⭐').trim() || '⭐',
      color: color.toLowerCase(),
      tag: String((draft && draft.tag) || '').trim()
    };
    S.attributes.push(a);
    saveConfig();
    return { ok: true, attribute: a };
  }

  /* ---------- 页面文案（左上角标题 / 副标题） ---------- */

  var BRAND_MAX = { title: 24, subtitle: 40 };
  var BRAND_DEFAULT = (seed && seed.BRANDING) || {
    title: '人生 RPG · 打卡练级器',
    subtitle: '把日子过成练级 · 打卡记录跟着账号走'
  };

  function brandingOf(st) {
    var b = (st && st.settings && st.settings.branding) || {};
    return {
      title: String(b.title == null || b.title === '' ? BRAND_DEFAULT.title : b.title),
      subtitle: String(b.subtitle == null ? BRAND_DEFAULT.subtitle : b.subtitle),
      isDefault: (!b.title && !b.subtitle)
    };
  }

  function getBranding() { init(); return brandingOf(S); }

  function updateBranding(patch) {
    init();
    if (!S.settings) S.settings = {};
    var cur = S.settings.branding || { title: '', subtitle: '' };
    if (patch.title !== undefined) {
      var t = String(patch.title || '').trim();
      if (!t) return { ok: false, reason: 'empty-title' };
      cur.title = t.slice(0, BRAND_MAX.title);
    }
    if (patch.subtitle !== undefined) {
      cur.subtitle = String(patch.subtitle || '').trim().slice(0, BRAND_MAX.subtitle);
    }
    S.settings.branding = cur;
    saveConfig();
    return { ok: true, branding: brandingOf(S) };
  }

  function resetBranding() {
    init();
    if (!S.settings) S.settings = {};
    S.settings.branding = { title: BRAND_DEFAULT.title, subtitle: BRAND_DEFAULT.subtitle };
    saveConfig();
    return { ok: true, branding: brandingOf(S) };
  }

  /* ---------- 日历与打卡记录 ---------- */

  function getCalendar(year, month0) {
    init();
    return rules.calendarMonth(S, year, month0);
  }

  function getCheckins(filter) {
    init();
    return rules.listCheckins(S, filter || {});
  }

  /* ---------- 冲刺 ---------- */

  function setSprint(cfg) {
    init();
    var sp = S.settings.sprint;
    if (cfg.title !== undefined) sp.title = String(cfg.title || '');
    if (cfg.startDay !== undefined) sp.startDay = cfg.startDay || null;
    if (cfg.endDay !== undefined) sp.endDay = cfg.endDay || null;
    if (cfg.enabled !== undefined) sp.enabled = !!cfg.enabled;
    if (cfg.habitIds !== undefined) sp.habitIds = (cfg.habitIds || []).slice();
    if (sp.enabled && sp.startDay && sp.endDay && sp.startDay > sp.endDay) {
      sp.enabled = false;
      saveConfig();
      return { ok: false, reason: 'start-after-end' };
    }
    saveConfig();
    return { ok: true, sprint: sp };
  }

  // 把当前全部启用任务同步进快照
  function syncSprintHabits() {
    init();
    S.settings.sprint.habitIds = S.habits.filter(function (h) { return h.enabled; }).map(function (h) { return h.id; });
    saveConfig();
    return { ok: true, count: S.settings.sprint.habitIds.length };
  }

  /* ---------- 导入导出 ---------- */

  function exportJson(now) {
    init();
    return JSON.stringify({
      app: 'reborn-life-rpg',
      exportedAt: stamp(now || new Date()),
      version: S.version,
      data: S
    }, null, 2);
  }

  function importJson(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, reason: 'bad-json' }; }
    var data = parsed && parsed.data ? parsed.data : parsed;
    if (!isUsable(data)) return { ok: false, reason: 'bad-shape' };
    if (typeof data.version !== 'number') return { ok: false, reason: 'bad-version' };
    if (data.version !== DATA_VERSION) {
      // v1 备份照样收：等级由 events 重算，金币总额也在事件里，不会丢账
      if (data.version === 1) data.version = DATA_VERSION;
      else return { ok: false, reason: 'unsupported-version' };
    }
    S = data;
    var saved = saveConfig();
    return { ok: true, saved: saved.ok, habits: data.habits.length, events: data.events.length };
  }

  /* ---------- 自检 ---------- */

  function selfCheck(now) {
    init(now);
    var at = now || new Date();
    var dayKey = rules.getDayKey(at);
    var problems = [];
    var d = rules.recompute(S, dayKey);

    // 1. 等级公式（Lv.0 起步）：145 XP 应为 Lv1 45/150
    var probe = rules.levelFromXp(145);
    if (probe.level !== 1 || probe.xpInLevel !== 45 || probe.need !== 150) {
      problems.push('等级公式异常：145 XP 得到 Lv' + probe.level + ' ' + probe.xpInLevel + '/' + probe.need);
    }
    // 2. 每日任务数 == 主列表长度（无周期任务时）
    if (!S.habits.some(function (h) { return h.enabled && (h.recurrence || {}).type && h.recurrence.type !== 'daily'; })) {
      if (rules.getTodayList(S, dayKey).main.length !== S.habits.filter(function (h) { return h.enabled; }).length) {
        problems.push('今日列表长度与启用任务数不一致');
      }
    }
    // 3. 今日已完成数不应超过总数
    var today = rules.getTodayList(S, dayKey);
    if (today.doneCount > today.total) problems.push('已完成数超过总数');

    // 4. 金币 = 打卡币 + 升级币 − 兑换币
    var fromCheckin = 0, fromLevel = 0, fromRedeem = 0;
    rules.collectChecked(S);
    Object.keys(rules.collectChecked(S)).forEach(function (k) { fromCheckin += rules.collectChecked(S)[k].coins || 0; });
    S.events.forEach(function (e) {
      if (e.type === 'levelup') fromLevel += e.coins || 0;
      if (e.type === 'redeem') fromRedeem += e.coins || 0;
    });
    if (d.coins !== fromCheckin + fromLevel - fromRedeem) problems.push('金币结算不自洽');

    return {
      ok: problems.length === 0,
      problems: problems,
      dayKey: dayKey,
      derived: d,
      today: today,
      sprint: rules.calcSprint(S, dayKey)
    };
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    init: init,
    reset: reset,
    getState: getState,
    getDerived: getDerived,
    getToday: getToday,
    getSprint: getSprint,
    checkin: checkin,
    uncheck: uncheck,
    wishCost: wishCost,
    redeem: redeem,
    addWish: addWish,
    removeWish: removeWish,
    addHabit: addHabit,
    updateHabit: updateHabit,
    setHabitEnabled: setHabitEnabled,
    moveHabit: moveHabit,
    removeHabit: removeHabit,
    addCategory: addCategory,
    updateCategory: updateCategory,
    removeCategory: removeCategory,
    categoriesOf: categoriesOf,
    habitsOf: habitsOf,
    updatePlayer: updatePlayer,
    getBranding: getBranding,
    updateBranding: updateBranding,
    resetBranding: resetBranding,
    getCalendar: getCalendar,
    getCheckins: getCheckins,
    addAttribute: addAttribute,
    updateAttribute: updateAttribute,
    setSprint: setSprint,
    syncSprintHabits: syncSprintHabits,
    exportJson: exportJson,
    importJson: importJson,
    selfCheck: selfCheck,
    onChange: onChange,
    mergeStates: mergeStates,
    applyMerged: applyMerged
  };

  root.RPG = root.RPG || {};
  root.RPG.store = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
