/* 人生 RPG · 规则层
 * 纯函数，不碰 DOM、不碰存储。浏览器与 Node 共用。
 * 全局挂载：RPG.rules
 */
(function (root) {
  'use strict';

  var DAY_START_HOUR = 4;        // 一天从 04:00 起算（23:30 睡觉类任务需要）
  var FOLD_GAP_DAYS = 15;        // 距建议日超过 15 天 → 折叠
  var LEVEL_BASE = 100;          // Lv.0 → Lv.1 需要 100
  var LEVEL_STEP = 50;           // 之后每级 +50（Lv.1→2 需 150、Lv.2→3 需 200）
  var BONUS_STEP = 5;            // 加成结果取整到 5 的倍数
  var WEEKDAY_CN = ['一', '二', '三', '四', '五', '六', '日'];

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function toDate(v) {
    if (v === undefined || v === null) return new Date();
    return v instanceof Date ? new Date(v.getTime()) : new Date(v);
  }
  function dateToDayKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dayKeyToDate(key) {
    var p = String(key).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0, 0);
  }

  /* ---------- 业务日 ---------- */

  function getDayKey(value) {
    var d = toDate(value);
    d.setHours(d.getHours() - DAY_START_HOUR);
    return dateToDayKey(d);
  }

  function shiftDay(dayKey, delta) {
    var d = dayKeyToDate(dayKey);
    d.setDate(d.getDate() + delta);
    return dateToDayKey(d);
  }

  function daysBetween(fromKey, toKey) {
    return Math.round((dayKeyToDate(toKey) - dayKeyToDate(fromKey)) / 86400000);
  }

  /* ---------- 周期键 ---------- */

  function isoWeekOf(dayKey) {
    var base = dayKeyToDate(dayKey);
    var d = new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()));
    var wd = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - wd);        // 移到本周四，周四决定 ISO 年
    var isoYear = d.getUTCFullYear();
    var yearStart = new Date(Date.UTC(isoYear, 0, 1));
    var week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return { year: isoYear, week: week };
  }

  function recurrenceType(rec) {
    return (rec && rec.type) || 'daily';
  }

  function getPeriodKey(dayKey, rec) {
    var type = recurrenceType(rec);
    if (type === 'weekly') {
      var w = isoWeekOf(dayKey);
      return 'W:' + w.year + '-W' + pad2(w.week);
    }
    if (type === 'monthly') return 'M:' + String(dayKey).slice(0, 7);
    if (type === 'yearly') return 'Y:' + String(dayKey).slice(0, 4);
    return 'D:' + dayKey;
  }

  function enumeratePeriods(startDay, endDay, rec) {
    var out = [], seen = {}, guard = 0;
    if (!startDay || !endDay) return out;
    var cur = dayKeyToDate(startDay), end = dayKeyToDate(endDay);
    while (cur <= end) {
      if (++guard > 6000) break;                  // 约 16 年，防死循环
      var key = getPeriodKey(dateToDayKey(cur), rec);
      if (!seen[key]) { seen[key] = 1; out.push(key); }
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  /* ---------- 建议日 ---------- */

  function clampToMonth(y, m0, day) {
    var last = new Date(y, m0 + 1, 0).getDate();   // 该月最后一天
    return dateToDayKey(new Date(y, m0, Math.min(day, last), 12));
  }

  function suggestedDays(dayKey, rec) {
    var type = recurrenceType(rec);
    if (type === 'weekly') {
      var wds = (rec.weekdays || []).slice().sort(function (a, b) { return a - b; });
      if (!wds.length) return [];
      var base = dayKeyToDate(dayKey);
      var isoDay = base.getDay() === 0 ? 7 : base.getDay();
      var monday = new Date(base.getTime());
      monday.setDate(monday.getDate() - (isoDay - 1));
      return wds.map(function (wd) {
        var d = new Date(monday.getTime());
        d.setDate(d.getDate() + (wd - 1));
        return dateToDayKey(d);
      });
    }
    if (type === 'monthly') {
      if (!rec.monthDay) return [];
      var b = dayKeyToDate(dayKey);
      return [clampToMonth(b.getFullYear(), b.getMonth(), rec.monthDay)];
    }
    if (type === 'yearly') {
      if (!rec.yearMonth || !rec.yearDay) return [];
      // 年度任务：本年建议日已过就顺延到明年。否则一条「每年体检」会从 1 月挂到 12 月
      var y = dayKeyToDate(dayKey).getFullYear();
      var key = clampToMonth(y, rec.yearMonth - 1, rec.yearDay);
      if (daysBetween(dayKey, key) < 0) key = clampToMonth(y + 1, rec.yearMonth - 1, rec.yearDay);
      return [key];
    }
    return [];
  }

  /* ---------- 生效区间与打卡窗口 ---------- */

  function isValidDayKey(k) { return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k); }

  // 任务可能只在某个日期区间内生效（如「寒假背单词 1-15 ~ 2-20」），区间外完全不出现
  function inActiveRange(habit, dayKey) {
    var from = habit && habit.activeFrom, to = habit && habit.activeTo;
    if (from && dayKey < from) return false;
    if (to && dayKey > to) return false;
    return true;
  }

  // 本周期内的建议日（不跨周期）：weekly=本周、monthly=本月、yearly=本年度
  function periodSuggestedDays(dayKey, rec) {
    var type = recurrenceType(rec);
    var base = dayKeyToDate(dayKey);
    if (type === 'weekly') {
      var wds = (rec.weekdays || []).slice().sort(function (a, b) { return a - b; });
      if (!wds.length) return [];
      var isoDay = base.getDay() === 0 ? 7 : base.getDay();
      var monday = new Date(base.getTime());
      monday.setDate(monday.getDate() - (isoDay - 1));
      return wds.map(function (wd) {
        var d = new Date(monday.getTime());
        d.setDate(d.getDate() + (wd - 1));
        return dateToDayKey(d);
      });
    }
    if (type === 'monthly') {
      if (!rec.monthDay) return [];
      return [clampToMonth(base.getFullYear(), base.getMonth(), rec.monthDay)];
    }
    if (type === 'yearly') {
      if (!rec.yearMonth || !rec.yearDay) return [];
      return [clampToMonth(base.getFullYear(), rec.yearMonth - 1, rec.yearDay)];
    }
    return [];
  }

  // 打卡窗口：建议日之前锁住（淡显、不可打）；建议日当天起到本周期结束可打（错过了还能补）
  // 打卡窗口
  // 优先级：**生效区间 > 循环建议日**
  //   - 设了区间：只要今天在区间内（调用方已校验），本周期任意一天都能打，建议日只作高亮
  //   - 没设区间：按建议日锁，未到日子不能提前刷分
  function checkinWindow(dayKey, rec, habit) {
    if (recurrenceType(rec) === 'daily') return { openFrom: dayKey, locked: false, byRange: false };
    if (habit && (habit.activeFrom || habit.activeTo)) {
      return { openFrom: habit.activeFrom || null, locked: false, byRange: true };
    }
    var days = periodSuggestedDays(dayKey, rec);
    if (!days.length) return { openFrom: null, locked: false, byRange: false };   // 未指定日期 = 本周期任意一天
    var openFrom = days.slice().sort()[0];
    return { openFrom: openFrom, locked: dayKey < openFrom, byRange: false };
  }

  function recurrenceLabel(rec) {
    var type = recurrenceType(rec);
    if (type === 'weekly') {
      var wds = rec.weekdays || [];
      if (!wds.length) return '每周';
      return '每周·' + wds.map(function (w) { return '周' + WEEKDAY_CN[w - 1]; }).join('/');
    }
    if (type === 'monthly') return rec.monthDay ? '每月 ' + rec.monthDay + ' 号' : '每月';
    if (type === 'yearly') {
      return (rec.yearMonth && rec.yearDay) ? '每年 ' + rec.yearMonth + '-' + rec.yearDay : '每年';
    }
    return '每天';
  }

  /* ---------- 等级与 XP ---------- */

  /* 六大属性从 Lv.0 起步：0–99 XP = Lv.0（100 满），100–249 = Lv.1（150 满）…
   * 即原曲线整体后移一级，need(n) = 100 + 50n */
  function levelNeed(level) { return LEVEL_BASE + LEVEL_STEP * level; }

  function levelFromXp(totalXp) {
    var xp = Math.max(0, totalXp || 0), level = 0, guard = 0;
    while (guard++ < 5000) {
      var need = levelNeed(level);
      if (xp < need) break;
      xp -= need;
      level++;
    }
    return { level: level, xpInLevel: xp, need: levelNeed(level), totalXp: Math.max(0, totalXp || 0) };
  }

  function levelUpCoins(newLevel) { return 50 + 10 * newLevel; }

  function bonusFactor(streak, enabled) {
    if (!enabled) return 1;
    if (streak >= 7) return 1.2;
    if (streak >= 3) return 1.1;
    return 1;
  }

  // 向上取整到 5 的倍数：向下取整会把 30XP 的 ×1.1 抹成 30，等于没加成
  // 用整数百分比算，避开 50×1.1 = 55.00000000000001 被 ceil 抬成 60 的浮点坑
  function applyBonus(baseXp, factor) {
    var pct = Math.round((factor || 1) * 100);
    var raw = (baseXp * pct) / 100;
    return Math.ceil(raw / BONUS_STEP - 1e-9) * BONUS_STEP;
  }

  function checkinCoins(xp, ratio) {
    return Math.floor((xp || 0) * (typeof ratio === 'number' ? ratio : 0));
  }

  /* ---------- 派生值 ---------- */

  function collectChecked(state) {
    var map = {};
    (state.events || []).forEach(function (e) {
      if (e.type === 'checkin') map[e.habitId + '|' + e.periodKey] = e;
      else if (e.type === 'uncheck') delete map[e.habitId + '|' + e.periodKey];
    });
    return map;
  }

  function isChecked(state, habitId, periodKey) {
    var map = collectChecked(state);
    return !!map[habitId + '|' + periodKey];
  }

  function attrTotalXp(state, attrId) {
    var map = collectChecked(state), sum = 0;
    Object.keys(map).forEach(function (k) {
      var e = map[k];
      if (e.attrId === attrId) sum += e.xp || 0;
    });
    return sum;
  }

  function streakDays(state, dayKey) {
    var map = collectChecked(state), hasDay = {};
    Object.keys(map).forEach(function (k) { hasDay[map[k].day] = 1; });
    var cursor = hasDay[dayKey] ? dayKey : shiftDay(dayKey, -1);
    var streak = 0, guard = 0;
    while (hasDay[cursor] && guard++ < 4000) {
      streak++;
      cursor = shiftDay(cursor, -1);
    }
    return streak;
  }

  function recompute(state, dayKey) {
    var map = collectChecked(state);
    var perAttr = {}, totalXp = 0, coinsFromCheckin = 0, days = {}, todayXp = 0;
    state.attributes.forEach(function (a) { perAttr[a.id] = 0; });
    Object.keys(map).forEach(function (k) {
      var e = map[k];
      totalXp += e.xp || 0;
      coinsFromCheckin += e.coins || 0;
      if (perAttr[e.attrId] !== undefined) perAttr[e.attrId] += e.xp || 0;
      days[e.day] = 1;
      if (e.day === dayKey) todayXp += e.xp || 0;
    });

    var attributes = state.attributes.map(function (a) {
      var lv = levelFromXp(perAttr[a.id]);
      return {
        id: a.id, name: a.name, icon: a.icon, color: a.color,
        totalXp: lv.totalXp, level: lv.level, xpInLevel: lv.xpInLevel, need: lv.need,
        percent: Math.min(100, Math.round((lv.xpInLevel / lv.need) * 100))
      };
    });

    var coinsFromLevel = 0, coinsFromRedeem = 0;
    (state.events || []).forEach(function (e) {
      if (e.type === 'levelup') coinsFromLevel += e.coins || 0;
      if (e.type === 'redeem') coinsFromRedeem += e.coins || 0;
    });

    // 总等级 = 六属性等级之和（初始全 Lv.0 → 总等级 0）
    var totalLevel = attributes.reduce(function (s, a) { return s + a.level; }, 0);
    return {
      attributes: attributes,
      totalXp: totalXp,
      todayXp: todayXp,
      coins: coinsFromCheckin + coinsFromLevel - coinsFromRedeem,
      activeDays: Object.keys(days).length,
      checkedCount: Object.keys(map).length,
      level: totalLevel
    };
  }

  /* ---------- 今日列表 ---------- */

  function getTodayList(state, dayKey) {
    var checked = collectChecked(state);
    var main = [], folded = [];

    (state.habits || []).forEach(function (h) {
      if (!h.enabled) return;
      if (!inActiveRange(h, dayKey)) return;              // 生效区间外：完全不出现
      var rec = h.recurrence || { type: 'daily' };
      var pk = getPeriodKey(dayKey, rec);
      var done = !!checked[h.id + '|' + pk];
      var win = checkinWindow(dayKey, rec, h);
      var item = {
        habitId: h.id, habit: h, periodKey: pk, done: done,
        isPeriodic: recurrenceType(rec) !== 'daily',
        locked: win.locked && !done, openFrom: win.openFrom, byRange: win.byRange,
        suggestedOn: null, isSuggestedToday: false
      };

      if (recurrenceType(rec) === 'daily' || done) { main.push(item); return; }

      var days = periodSuggestedDays(dayKey, rec);
      if (days.length) {
        item.suggestedOn = days[0];
        item.isSuggestedToday = days.indexOf(dayKey) >= 0;
      }

      if (item.locked) {
        // 未到建议日：太远的先收进折叠区，临近的留主列表（淡显不可打）
        var gap = days.length ? daysBetween(dayKey, days[0]) : 0;
        if (gap > FOLD_GAP_DAYS) folded.push(item); else main.push(item);
        return;
      }
      // 已到建议日（含已过未做的欠账）：一律留主列表，允许补打
      main.push(item);
    });

    main.sort(function (a, b) {
      if (a.isSuggestedToday !== b.isSuggestedToday) return a.isSuggestedToday ? -1 : 1;
      if (a.locked !== b.locked) return a.locked ? 1 : -1;
      return (a.habit.order || 0) - (b.habit.order || 0);
    });
    folded.sort(function (a, b) {
      return (a.suggestedOn || '') < (b.suggestedOn || '') ? -1 : 1;
    });

    return {
      dayKey: dayKey,
      main: main,
      folded: folded,
      doneCount: main.filter(function (i) { return i.done; }).length + folded.filter(function (i) { return i.done; }).length,
      // 分母只算此刻真的能打的（锁定的没到日子，计进去会让完成率永远到不了 100%）
      total: main.filter(function (i) { return !i.locked; }).length
    };
  }

  /* ---------- 冲刺目标 ---------- */

  function calcSprint(state, dayKey) {
    var sp = state.settings && state.settings.sprint;
    if (!sp || !sp.enabled || !sp.startDay || !sp.endDay) return null;
    var checked = collectChecked(state);
    var ids = sp.habitIds || [];
    var total = 0, done = 0, nextSuggested = null;

    (state.habits || []).forEach(function (h) {
      if (!h.enabled) return;                                  // 停用任务整体剔除
      if (ids.length && ids.indexOf(h.id) < 0) return;          // 未纳入快照
      var rec = h.recurrence || { type: 'daily' };
      // 冲刺区间与任务生效区间取交集，区间外的不计入分母
      var from = sp.startDay, to = sp.endDay;
      if (h.activeFrom && h.activeFrom > from) from = h.activeFrom;
      if (h.activeTo && h.activeTo < to) to = h.activeTo;
      if (from > to) return;
      enumeratePeriods(from, to, rec).forEach(function (pk) {
        total++;
        if (checked[h.id + '|' + pk]) done++;
      });
    });

    var daysLeft = daysBetween(dayKey, sp.endDay);
    return {
      title: sp.title || '',
      startDay: sp.startDay,
      endDay: sp.endDay,
      total: total,
      done: done,
      remaining: Math.max(0, total - done),
      daysLeft: daysLeft,
      ended: daysLeft < 0,
      percent: total ? Math.round((done / total) * 100) : 0
    };
  }

  /* ---------- 日历与打卡记录 ---------- */

  function monthLength(year, month0) { return new Date(year, month0 + 1, 0).getDate(); }

  /* 一个月的每日完成情况。
   * 分母直接用 getTodayList 的口径（锁定/区间外的任务不计入），保证日历和今日列表对得上。
   * 返回的 firstWeekday 以周一为 1、周日为 7，方便前端排格子。 */
  function calendarMonth(state, year, month0) {
    var n = monthLength(year, month0);
    var checked = collectChecked(state);
    var xpByDay = {};
    Object.keys(checked).forEach(function (k) {
      var e = checked[k];
      if (!e || e.type !== 'checkin' || !e.day) return;
      xpByDay[e.day] = (xpByDay[e.day] || 0) + (e.xp || 0);
    });

    var days = [], sumDone = 0, sumTotal = 0, sumXp = 0, activeDays = 0;
    for (var d = 1; d <= n; d++) {
      var key = dateToDayKey(new Date(year, month0, d, 12));
      var t = getTodayList(state, key);
      var xp = xpByDay[key] || 0;
      sumDone += t.doneCount; sumTotal += t.total; sumXp += xp;
      if (t.doneCount > 0) activeDays++;
      days.push({
        dayKey: key, day: d, done: t.doneCount, total: t.total, xp: xp,
        percent: t.total ? Math.round((t.doneCount / t.total) * 100) : (t.doneCount ? 100 : 0)
      });
    }

    var first = new Date(year, month0, 1, 12);
    return {
      year: year, month: month0 + 1, days: days,
      firstWeekday: first.getDay() === 0 ? 7 : first.getDay(),
      stats: {
        done: sumDone, total: sumTotal, xp: sumXp, activeDays: activeDays,
        percent: sumTotal ? Math.round((sumDone / sumTotal) * 100) : 0
      }
    };
  }

  /* 所有有效打卡（已被撤销的不算），可按属性 / 分类 / 任务 / 日期区间过滤。
   * 按日倒序，同一天按时间倒序。 */
  function listCheckins(state, filter) {
    filter = filter || {};
    var checked = collectChecked(state);
    var hMap = {}, aMap = {}, cMap = {};
    (state.habits || []).forEach(function (h) { hMap[h.id] = h; });
    (state.attributes || []).forEach(function (a) { aMap[a.id] = a; });
    (state.categories || []).forEach(function (c) { cMap[c.id] = c; });

    var rows = [];
    Object.keys(checked).forEach(function (k) {
      var e = checked[k];
      if (!e || e.type !== 'checkin' || !e.day) return;
      if (filter.from && e.day < filter.from) return;
      if (filter.to && e.day > filter.to) return;
      if (filter.attrId && e.attrId !== filter.attrId) return;
      if (filter.habitId && e.habitId !== filter.habitId) return;

      var h = hMap[e.habitId] || null;
      var catId = h ? h.categoryId : null;
      if (filter.categoryId && catId !== filter.categoryId) return;

      rows.push({
        id: e.id, ts: e.ts, day: e.day, periodKey: e.periodKey,
        habitId: e.habitId,
        habitTitle: h ? h.title : '（已删除的任务）',
        icon: h ? (h.icon || '📌') : '❓',
        attrId: e.attrId,
        attrName: aMap[e.attrId] ? aMap[e.attrId].name : e.attrId,
        categoryName: (catId && cMap[catId]) ? cMap[catId].name : '未分类',
        xp: e.xp || 0, coins: e.coins || 0
      });
    });

    rows.sort(function (x, y) {
      if (x.day !== y.day) return x.day < y.day ? 1 : -1;
      return String(y.ts) < String(x.ts) ? -1 : 1;
    });

    var xp = 0, coins = 0, daySet = {};
    rows.forEach(function (r) { xp += r.xp; coins += r.coins; daySet[r.day] = 1; });

    return {
      rows: rows, count: rows.length, xp: xp, coins: coins,
      days: Object.keys(daySet).length
    };
  }

  var api = {
    DAY_START_HOUR: DAY_START_HOUR,
    FOLD_GAP_DAYS: FOLD_GAP_DAYS,
    WEEKDAY_CN: WEEKDAY_CN,
    getDayKey: getDayKey,
    shiftDay: shiftDay,
    daysBetween: daysBetween,
    isoWeekOf: isoWeekOf,
    getPeriodKey: getPeriodKey,
    enumeratePeriods: enumeratePeriods,
    suggestedDays: suggestedDays,
    periodSuggestedDays: periodSuggestedDays,
    checkinWindow: checkinWindow,
    inActiveRange: inActiveRange,
    isValidDayKey: isValidDayKey,
    recurrenceLabel: recurrenceLabel,
    levelNeed: levelNeed,
    levelFromXp: levelFromXp,
    levelUpCoins: levelUpCoins,
    bonusFactor: bonusFactor,
    applyBonus: applyBonus,
    checkinCoins: checkinCoins,
    collectChecked: collectChecked,
    isChecked: isChecked,
    attrTotalXp: attrTotalXp,
    streakDays: streakDays,
    recompute: recompute,
    getTodayList: getTodayList,
    calendarMonth: calendarMonth,
    listCheckins: listCheckins,
    monthLength: monthLength,
    calcSprint: calcSprint
  };

  root.RPG = root.RPG || {};
  root.RPG.rules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
