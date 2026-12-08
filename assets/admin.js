/* 人生 RPG · 后台管理页
 * 职责：任务 CRUD（含两级联动、循环配置）、属性编辑、分类 CRUD、数据备份。
 * 与打卡页共用 localStorage，保存后另一页刷新即生效。
 */
(function () {
  'use strict';

  var R = window.RPG.rules;
  var store = window.RPG.store;
  var $ = function (id) { return document.getElementById(id); };

  var editingId = null;          // null = 新建模式

  var REASON = {
    'empty-title': '任务名称不能为空',
    'empty-name': '名称不能为空',
    'bad-xp': 'XP 必须是大于 0 的数字',
    'bad-attr': '属性不存在，请先到「属性与分类」建一个',
    'bad-color': '颜色必须是 #RRGGBB 格式',
    'duplicate': '同一属性下已有同名分类',
    'has-history': '这条任务已有打卡记录，只能停用，不能删除',
    'no-habit': '任务不存在',
    'no-category': '分类不存在',
    'no-attr': '属性不存在',
    'bad-range': '生效区间不合法：起始日不能晚于截止日',
    'inactive': '任务当前不在生效区间内',
    'locked': '还没到建议日，现在不能打卡',
    'edge': '已经到边界了'
  };
  function reasonText(code) { return REASON[code] || code; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  var msgTimer = null;
  function msg(text, cls) {
    var box = $('msg');
    box.hidden = false;
    box.className = 'msg ' + (cls || 'ok');
    box.textContent = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { box.hidden = true; }, 3600);
  }

  /* ---------- 基础：下拉与循环 ---------- */

  function fillAttrSelect(sel, keep) {
    var attrs = store.getState().attributes;
    var cur = keep !== undefined ? keep : sel.value;
    sel.innerHTML = attrs.map(function (a) {
      return '<option value="' + a.id + '">' + esc(a.icon + ' ' + a.name) + '</option>';
    }).join('');
    if (cur && attrs.some(function (a) { return a.id === cur; })) sel.value = cur;
  }

  // 两级联动：一级属性决定二级分类的可选项
  function syncCatOptions(preferred) {
    var st = store.getState();
    var attrId = $('fAttr').value;
    var cats = st.categories.filter(function (c) { return c.attrId === attrId; });
    var cur = preferred !== undefined ? preferred : $('fCat').value;
    $('fCat').innerHTML = '<option value="">未分类</option>' + cats.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
    $('fCat').value = (cur && cats.some(function (c) { return c.id === cur; })) ? cur : '';
  }

  function setWeekdays(list) {
    var want = (list || []).map(Number);
    Array.prototype.forEach.call($('weekdayChips').children, function (b) {
      var wd = Number(b.getAttribute('data-wd'));
      b.classList.toggle('on', want.indexOf(wd) >= 0);
    });
  }

  function readRecurrence() {
    var type = $('fType').value;
    var rec = { type: type, weekdays: [], monthDay: null, yearMonth: null, yearDay: null };
    if (type === 'weekly') {
      rec.weekdays = Array.prototype.filter.call($('weekdayChips').children, function (b) {
        return b.classList.contains('on');
      }).map(function (b) { return Number(b.getAttribute('data-wd')); });
    }
    if (type === 'monthly') rec.monthDay = Number($('fMonthDay').value) || 1;
    if (type === 'yearly') {
      rec.yearMonth = Number($('fYearMonth').value) || 1;
      rec.yearDay = Number($('fYearDay').value) || 1;
    }
    return rec;
  }

  /* 生效区间：空 = 永久；只填一端 = 单边 */
  function readRange() {
    return {
      activeFrom: $('fFrom').value || null,
      activeTo: $('fTo').value || null
    };
  }

  function syncRangeHint() {
    var r = readRange();
    var box = $('rangeHint');
    if (!r.activeFrom && !r.activeTo) {
      box.textContent = '留空 = 长期有效；只填一端 = 单边生效；区间外任务不出现在今日列表。';
      box.classList.remove('bad');
      return;
    }
    if (r.activeFrom && r.activeTo && r.activeFrom > r.activeTo) {
      box.textContent = '起始日晚于截止日，保存会被拒绝。';
      box.classList.add('bad');
      return;
    }
    box.classList.remove('bad');
    box.textContent = '仅在 ' + (r.activeFrom || '不限') + ' ~ ' + (r.activeTo || '不限') +
      ' 之间出现在今日列表（如「寒假背单词」1-15 ~ 2-20）。';
  }

  function syncRecurUI() {
    var type = $('fType').value;
    $('recWeekly').hidden = type !== 'weekly';
    $('recMonthly').hidden = type !== 'monthly';
    $('recYearly').hidden = type !== 'yearly';

    var hint;
    if (type === 'daily') {
      hint = '每天都出现在今日任务里。';
    } else {
      hint = '整个周期都在列表里，所选日期只作「建议日」高亮 —— 错过也能补做。';
      var days = R.suggestedDays(R.getDayKey(new Date()), readRecurrence());
      if (days.length) hint += ' 本期建议日：' + days.join('、');
      else hint += ' 未指定日期 = 本周期任意一天。';
      hint += ' 距建议日超 15 天且还没到，会先收进「其他周期任务」折叠区。';
    }
    $('recHint').textContent = hint;
  }

  /* ---------- 图标选择器 ---------- */

  var EMOJI_GROUPS = [
    { name: '健康 / 运动', list: ['💪', '🏃', '🚶', '🚴', '🏊', '🧘', '🏋️', '😴', '🛏️', '🥗', '💧', '🍎', '☀️', '🌙', '🩺', '🦷', '🧴', '🫁'] },
    { name: '学习 / 输入', list: ['📚', '📖', '📝', '🧠', '🔍', '🎧', '🗣️', '🧩', '💡', '🎓', '📰', '🖊️', '⌨️', '📐', '🧪', '🗺️', '📅', '🈶'] },
    { name: '财务', list: ['💰', '💵', '🧾', '📈', '📉', '💳', '🏦', '🪙', '📊', '🧮', '🏠', '🚗', '🛒', '🎁', '📦', '🔖'] },
    { name: '社交 / 情感', list: ['🤝', '💬', '📞', '❤️', '🫶', '🎉', '🍻', '☕', '👨‍👩‍👧', '🐶', '🐱', '🌹', '💌', '🫂', '🙏', '🥂'] },
    { name: '事业 / 执行', list: ['🚀', '🎯', '💼', '⏰', '📌', '📋', '✅', '🔧', '⚙️', '🏆', '🔥', '⭐', '🧭', '🖥️', '📱', '🗂️'] },
    { name: '创作 / 生活', list: ['✍️', '🎨', '🎸', '🎬', '📷', '🎤', '🧶', '🌱', '🍵', '🧹', '🍳', '🎮', '🧳', '🛠️', '🪴', '🕯️'] }
  ];

  function buildEmojiPanel() {
    var html = '';
    EMOJI_GROUPS.forEach(function (g) {
      html += '<div class="em-group">' + esc(g.name) + '</div>';
      g.list.forEach(function (em) {
        html += '<button type="button" class="em" data-em="' + em + '" title="' + em + '">' + em + '</button>';
      });
    });
    $('emojiPanel').innerHTML = html;
  }

  function markEmoji() {
    var cur = $('fIcon').value.trim();
    Array.prototype.forEach.call($('emojiPanel').querySelectorAll('.em'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-em') === cur);
    });
  }

  function toggleEmoji(show) {
    var box = $('emojiPanel');
    var want = (show === undefined) ? box.hidden : !!show;
    box.hidden = !want;
    $('btnEmoji').classList.toggle('on', want);
    if (want) markEmoji();
  }

  /* ---------- 表单：载入 / 重置 / 保存 ---------- */

  function resetForm() {
    editingId = null;
    $('formTitle').textContent = '新建任务';
    $('btnSave').textContent = '保存任务';
    $('btnCancelEdit').hidden = true;
    $('taskForm').reset();
    $('fXp').value = 50;
    $('fIcon').value = '';
    toggleEmoji(false);
    $('fType').value = 'daily';
    $('fMonthDay').value = 1;
    $('fYearMonth').value = 1;
    $('fYearDay').value = 1;
    $('fFrom').value = '';
    $('fTo').value = '';
    setWeekdays([]);
    fillAttrSelect($('fAttr'));
    syncCatOptions('');
    syncRecurUI();
    syncRangeHint();
    Array.prototype.forEach.call(document.querySelectorAll('.titem.editing'), function (el) {
      el.classList.remove('editing');
    });
  }

  function loadHabit(id) {
    var st = store.getState();
    var h = st.habits.filter(function (x) { return x.id === id; })[0];
    if (!h) return;

    editingId = id;
    $('formTitle').textContent = '编辑任务';
    $('btnSave').textContent = '保存修改';
    $('btnCancelEdit').hidden = false;

    $('fTitle').value = h.title;
    $('fXp').value = h.xp;
    $('fIcon').value = h.icon || '';
    toggleEmoji(false);
    markEmoji();
    fillAttrSelect($('fAttr'), h.attrId);
    syncCatOptions(h.categoryId || '');

    var rec = h.recurrence || { type: 'daily' };
    $('fType').value = rec.type || 'daily';
    setWeekdays(rec.weekdays || []);
    $('fMonthDay').value = rec.monthDay || 1;
    $('fYearMonth').value = rec.yearMonth || 1;
    $('fYearDay').value = rec.yearDay || 1;
    $('fFrom').value = h.activeFrom || '';
    $('fTo').value = h.activeTo || '';
    syncRecurUI();
    syncRangeHint();

    Array.prototype.forEach.call(document.querySelectorAll('.titem'), function (el) {
      el.classList.toggle('editing', el.getAttribute('data-habit') === id);
    });
    if ($('tabs').querySelector('.tab.on').getAttribute('data-tab') === 'task') {
      $('formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  $('taskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var draft = {
      title: $('fTitle').value,
      xp: Number($('fXp').value),
      attrId: $('fAttr').value,
      categoryId: $('fCat').value || null,
      icon: $('fIcon').value.trim(),
      recurrence: readRecurrence(),
      activeFrom: $('fFrom').value || null,
      activeTo: $('fTo').value || null
    };
    var wasEditing = !!editingId;
    var res = wasEditing ? store.updateHabit(editingId, draft) : store.addHabit(draft);
    if (!res.ok) { msg('保存失败：' + reasonText(res.reason), 'bad'); return; }

    var label = (res.habit && res.habit.title) || draft.title;
    resetForm();
    render();
    msg(wasEditing ? '已保存「' + label + '」' : '已新建「' + label + '」· 回打卡页刷新即可看到', 'ok');
  });

  $('btnCancelEdit').addEventListener('click', function () {
    resetForm();
    render();
    msg('已取消编辑', 'ok');
  });

  $('fAttr').addEventListener('change', function () { syncCatOptions(''); syncRecurUI(); });
  $('fIcon').addEventListener('input', function () { if (!$('emojiPanel').hidden) markEmoji(); });
  $('fType').addEventListener('change', function () { syncRecurUI(); });
  $('fMonthDay').addEventListener('change', function () { syncRecurUI(); });
  $('fYearMonth').addEventListener('change', function () { syncRecurUI(); });
  $('fYearDay').addEventListener('change', function () { syncRecurUI(); });
  $('fFrom').addEventListener('change', syncRangeHint);
  $('fTo').addEventListener('change', syncRangeHint);
  $('fFrom').addEventListener('input', syncRangeHint);
  $('fTo').addEventListener('input', syncRangeHint);
  $('btnClearRange').addEventListener('click', function () {
    $('fFrom').value = '';
    $('fTo').value = '';
    syncRangeHint();
  });

  Array.prototype.forEach.call($('weekdayChips').children, function (b) {
    b.addEventListener('click', function () {
      b.classList.toggle('on');
      syncRecurUI();
    });
  });

  /* ---------- 渲染：任务清单 ---------- */

  function renderTaskList() {
    var st = store.getState();
    var today = store.getToday();
    var lockedIds = {};
    today.main.concat(today.folded).forEach(function (i) { if (i.locked) lockedIds[i.habitId] = 1; });
    var activeIds = {};
    today.main.concat(today.folded).forEach(function (i) { activeIds[i.habitId] = 1; });
    var list = st.habits.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var on = list.filter(function (h) { return h.enabled; }).length;
    $('taskCount').textContent = list.length + ' 个 · 启用 ' + on;

    if (!list.length) {
      $('taskListAdm').innerHTML = '<p class="empty">还没有任务，先在上面新建一个。</p>';
      return;
    }

    $('taskListAdm').innerHTML = list.map(function (h, i) {
      var attr = st.attributes.filter(function (a) { return a.id === h.attrId; })[0] || {};
      var cat = st.categories.filter(function (c) { return c.id === h.categoryId; })[0];
      var used = st.events.some(function (e) { return e.habitId === h.id; });
      var rangeTag = (h.activeFrom || h.activeTo)
        ? '<span class="tag warn">' + esc((h.activeFrom || '不限') + '~' + (h.activeTo || '不限')) + '</span>' : '';
      var stateTag = !h.enabled ? '<span class="tag">已停用</span>'
        : (lockedIds[h.id] ? '<span class="tag">未到建议日</span>'
          : (activeIds[h.id] ? '' : '<span class="tag">当前不在区间</span>'));
      return '' +
        '<div class="titem' + (h.enabled ? '' : ' off') + '" data-habit="' + h.id + '">' +
          '<span class="tic">' + esc(h.icon || '📌') + '</span>' +
          '<div class="tmain">' +
            '<div class="tn">' + esc(h.title) + rangeTag + stateTag + '</div>' +
            '<div class="tm">' +
              esc((attr.icon || '') + ' ' + (attr.name || h.attrId)) + ' · ' +
              esc(cat ? cat.name : '未分类') + ' · ' +
              esc(R.recurrenceLabel(h.recurrence)) +
            '</div>' +
          '</div>' +
          '<span class="txp">+' + h.xp + '</span>' +
          '<div class="tops">' +
            '<button data-mv="' + h.id + '|-1" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button data-mv="' + h.id + '|1" title="下移"' + (i === list.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '</div>' +
          '<div class="tacts">' +
            '<button data-edit="' + h.id + '">编辑</button>' +
            '<button data-toggle="' + h.id + '">' + (h.enabled ? '停用' : '启用') + '</button>' +
            '<button class="danger" data-del="' + h.id + '"' +
              (used ? ' disabled title="已有打卡记录，只能停用"' : '') + '>删除</button>' +
          '</div>' +
        '</div>';
    }).join('');
  }

  /* ---------- 渲染：属性 ---------- */

  function renderAttrEditor() {
    var st = store.getState();
    $('attrEditor').innerHTML = st.attributes.map(function (a) {
      var n = st.habits.filter(function (h) { return h.attrId === a.id; }).length;
      return '' +
        '<div class="acard" data-attr="' + a.id + '">' +
          '<div class="ahead" style="border-left-color:' + a.color + '">' +
            '<span class="aicon">' + esc(a.icon) + '</span>' +
            '<b>' + esc(a.name) + '</b>' +
            '<span class="ameta">' + n + ' 个任务 · ' + esc(a.id) + '</span>' +
          '</div>' +
          '<div class="frow">' +
            '<label class="field grow"><span>名称</span>' +
              '<input data-f="name" maxlength="8" value="' + esc(a.name) + '"></label>' +
            '<label class="field ic"><span>图标</span>' +
              '<input data-f="icon" maxlength="4" value="' + esc(a.icon) + '"></label>' +
          '</div>' +
          '<div class="frow">' +
            '<label class="field grow"><span>一句话标签</span>' +
              '<input data-f="tag" maxlength="16" value="' + esc(a.tag || '') + '" placeholder="如：身体是本金"></label>' +
            '<label class="field col"><span>颜色</span>' +
              '<input data-f="color" maxlength="7" value="' + a.color + '"></label>' +
          '</div>' +
          '<div class="actions"><button class="primary" data-saveattr="' + a.id + '">保存</button></div>' +
        '</div>';
    }).join('');
  }

  /* ---------- 渲染：分类 ---------- */

  function renderCatGroups() {
    var st = store.getState();
    $('catGroups').innerHTML = st.attributes.map(function (a) {
      var cats = st.categories.filter(function (c) { return c.attrId === a.id; });
      var chips = cats.length ? cats.map(function (c) {
        var used = st.habits.filter(function (h) { return h.categoryId === c.id; }).length;
        return '<span class="cchip" data-cat="' + c.id + '">' +
            '<b>' + esc(c.name) + '</b>' +
            (used ? '<i>' + used + '</i>' : '') +
            '<button type="button" class="mini" data-rencat="' + c.id + '" title="改名">✎</button>' +
            '<button type="button" class="mini bad" data-delcat="' + c.id + '" title="删除">✕</button>' +
          '</span>';
      }).join('') : '<span class="empty-mini">暂无分类</span>';
      return '<div class="cgroup">' +
          '<div class="cgh"><span>' + esc(a.icon) + '</span>' + esc(a.name) + '</div>' +
          '<div class="chips">' + chips + '</div>' +
        '</div>';
    }).join('');
  }

  function startRenameCat(catId) {
    var chip = document.querySelector('.cchip[data-cat="' + catId + '"]');
    var cat = store.getState().categories.filter(function (c) { return c.id === catId; })[0];
    if (!chip || !cat) return;

    chip.innerHTML = '<input class="cin" maxlength="10" value="' + esc(cat.name) + '">';
    var inp = chip.querySelector('input');
    inp.focus();
    inp.select();

    var done = false;
    function commit(accept) {
      if (done) return;
      done = true;
      if (!accept) { renderCatGroups(); return; }
      var res = store.updateCategory(catId, { name: inp.value });
      if (!res.ok) {
        msg('改名失败：' + reasonText(res.reason), 'bad');
        renderCatGroups();
        return;
      }
      renderCatGroups();
      syncCatOptions($('fCat').value);
      renderTaskList();
      msg('已改名为「' + res.category.name + '」', 'ok');
    }
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    });
    inp.addEventListener('blur', function () { commit(true); });
  }

  /* ---------- 打卡记录 ---------- */

  var recFilter = { attrId: '', categoryId: '', habitId: '', from: '', to: '' };
  var REC_LIMIT = 400;

  function fillRecSelects() {
    var st = store.getState();

    // 属性
    var keepAttr = recFilter.attrId;
    $('rAttr').innerHTML = '<option value="">全部属性</option>' + st.attributes.map(function (a) {
      return '<option value="' + a.id + '">' + esc(a.icon + ' ' + a.name) + '</option>';
    }).join('');
    if (keepAttr && st.attributes.some(function (a) { return a.id === keepAttr; })) $('rAttr').value = keepAttr;
    else recFilter.attrId = '';

    // 分类：跟着属性收窄
    var cats = st.categories.filter(function (c) { return !recFilter.attrId || c.attrId === recFilter.attrId; });
    $('rCat').innerHTML = '<option value="">' + (recFilter.attrId ? '该属性下全部' : '全部分类') + '</option>' +
      cats.map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
      }).join('');
    if (recFilter.categoryId && cats.some(function (c) { return c.id === recFilter.categoryId; })) $('rCat').value = recFilter.categoryId;
    else recFilter.categoryId = '';

    // 任务：跟着属性 / 分类收窄
    var habits = st.habits.filter(function (h) {
      if (recFilter.attrId && h.attrId !== recFilter.attrId) return false;
      if (recFilter.categoryId && h.categoryId !== recFilter.categoryId) return false;
      return true;
    });
    $('rHabit').innerHTML = '<option value="">全部任务</option>' + habits.map(function (h) {
      return '<option value="' + h.id + '">' + esc((h.icon || '') + ' ' + h.title) + '</option>';
    }).join('');
    if (recFilter.habitId && habits.some(function (h) { return h.id === recFilter.habitId; })) $('rHabit').value = recFilter.habitId;
    else recFilter.habitId = '';
  }

  var WEEK_FULL = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function hhmm(ts) {
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return isNaN(d.getTime()) ? '' : p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function renderRecords() {
    fillRecSelects();
    var res = store.getCheckins(recFilter);
    $('recCount').textContent = res.count ? res.count + ' 次' : '';
    $('recSum').innerHTML = '<b>' + res.count + '</b> 次打卡 · 覆盖 <b>' + res.days + '</b> 天 · ' +
      '累计 <b>' + res.xp + '</b> XP · <b>' + res.coins + '</b> 金币';

    if (!res.count) {
      $('recList').innerHTML = '<div class="rec-empty">没有符合条件的记录</div>';
      return;
    }

    // 按天分组：日期一行，下面挂当天的每一条
    var groups = [], lastDay = null;
    res.rows.forEach(function (r) {
      if (r.day !== lastDay) {
        lastDay = r.day;
        var d = r.day.split('-');
        var wd = WEEK_FULL[new Date(+d[0], +d[1] - 1, +d[2]).getDay()];
        groups.push({ day: r.day, week: wd, rows: [] });
      }
      groups[groups.length - 1].rows.push(r);
    });

    var shown = 0, html = '';
    groups.forEach(function (g) {
      if (shown >= REC_LIMIT) return;
      var dayXp = g.rows.reduce(function (s, r) { return s + r.xp; }, 0);
      html += '<div class="rec-day"><div class="rec-dh"><b>' + esc(g.day) + '</b>' +
        '<span>' + g.week + ' · ' + g.rows.length + ' 次 · +' + dayXp + ' XP</span></div>';
      g.rows.forEach(function (r) {
        if (shown >= REC_LIMIT) return;
        shown++;
        html += '<div class="rec-row">' +
          '<span class="rt">' + esc(hhmm(r.ts)) + '</span>' +
          '<span class="ri">' + r.icon + '</span>' +
          '<span class="rn">' + esc(r.habitTitle) + '</span>' +
          '<span class="rc">' + esc(r.categoryName) + ' · ' + esc(r.attrName) + '</span>' +
          '<span class="rx">+' + r.xp + '</span>' +
          '</div>';
      });
      html += '</div>';
    });
    if (res.count > REC_LIMIT) {
      html += '<div class="rec-more">只显示最近 ' + REC_LIMIT + ' 条，用上面的筛选能看更早的记录。</div>';
    }
    $('recList').innerHTML = html;
  }

  function recQuick(kind) {
    var today = R.getDayKey(new Date());
    if (kind === 'all') {
      recFilter.from = ''; recFilter.to = '';
    } else if (kind === 'month') {
      recFilter.from = today.slice(0, 7) + '-01'; recFilter.to = today;
    } else {
      var n = Number(kind) || 7;
      recFilter.from = R.shiftDay(today, -(n - 1)); recFilter.to = today;
    }
    $('rFrom').value = recFilter.from;
    $('rTo').value = recFilter.to;
    renderRecords();
  }

  /* ---------- 页面文案 ---------- */

  function renderBrandForm() {
    var b = store.getBranding();
    if ($('bTitle') && document.activeElement !== $('bTitle')) $('bTitle').value = b.title;
    if ($('bSub') && document.activeElement !== $('bSub')) $('bSub').value = b.subtitle;
  }

  /* ---------- 数据面板 ---------- */

  function renderDataPane() {
    var st = store.getState();
    var d = store.getDerived();
    $('dataBadge').textContent = st.habits.length + ' 任务 · ' + st.categories.length + ' 分类 · ' + st.events.length + ' 条记录';
    $('out').textContent =
      '属性 ' + st.attributes.length + ' 个 · 分类 ' + st.categories.length +
      ' · 任务 ' + st.habits.length + '（启用 ' + st.habits.filter(function (h) { return h.enabled; }).length + '）\n' +
      '事件 ' + st.events.length + ' 条 · 累计 ' + d.totalXp + ' XP · 金币 ' + d.coins + ' · 活跃 ' + d.activeDays + ' 天\n' +
      '存储键 ' + store.STORAGE_KEY;
  }

  /* ---------- 总渲染 ---------- */

  function render() {
    store.init();
    fillAttrSelect($('fAttr'));
    fillAttrSelect($('catAttr'));
    if (editingId) {
      var h = store.getState().habits.filter(function (x) { return x.id === editingId; })[0];
      if (h) syncCatOptions(h.categoryId || '');
      else { editingId = null; resetForm(); }
    } else {
      syncCatOptions('');
    }
    syncRecurUI();
    renderTaskList();
    renderAttrEditor();
    renderCatGroups();
    renderRecords();
    renderBrandForm();
    renderDataPane();
  }

  /* ---------- 事件 ---------- */

  document.addEventListener('click', function (e) {
    var closest = function (sel) { return e.target && e.target.closest ? e.target.closest(sel) : null; };

    // 点面板外任意处 → 收起图标选择器
    if (!closest('.emoji-panel') && !closest('#btnEmoji')) toggleEmoji(false);

    var btn = closest('button');
    if (!btn) return;

    if (btn.id === 'btnEmoji') { toggleEmoji(); return; }
    if (btn.hasAttribute('data-em')) {
      $('fIcon').value = btn.getAttribute('data-em');
      markEmoji();
      toggleEmoji(false);
      return;
    }

    // 任务：编辑 / 停用 / 删除 / 排序
    if (btn.hasAttribute('data-edit')) { loadHabit(btn.getAttribute('data-edit')); return; }

    if (btn.hasAttribute('data-toggle')) {
      var id = btn.getAttribute('data-toggle');
      var cur = store.getState().habits.filter(function (x) { return x.id === id; })[0];
      if (!cur) return;
      store.setHabitEnabled(id, !cur.enabled);
      if (!cur.enabled) { render(); msg('已启用「' + cur.title + '」', 'ok'); }
      else { render(); msg('已停用「' + cur.title + '」，历史记录保留', 'ok'); }
      return;
    }

    if (btn.hasAttribute('data-del')) {
      var did = btn.getAttribute('data-del');
      var target = store.getState().habits.filter(function (x) { return x.id === did; })[0];
      if (!target) return;
      if (!window.confirm('删除「' + target.title + '」？此操作不可撤销。')) return;
      var r = store.removeHabit(did);
      if (!r.ok) { msg('删除失败：' + reasonText(r.reason), 'bad'); return; }
      if (editingId === did) resetForm();
      render();
      msg('已删除「' + target.title + '」', 'ok');
      return;
    }

    if (btn.hasAttribute('data-mv')) {
      var p = btn.getAttribute('data-mv').split('|');
      var mv = store.moveHabit(p[0], Number(p[1]));
      if (!mv.ok) { msg('排序失败：' + reasonText(mv.reason), 'bad'); return; }
      render();
      return;
    }

    // 属性：保存
    if (btn.hasAttribute('data-saveattr')) {
      var aid = btn.getAttribute('data-saveattr');
      var card = document.querySelector('.acard[data-attr="' + aid + '"]');
      if (!card) return;
      var get = function (f) { return card.querySelector('[data-f="' + f + '"]').value; };
      var res = store.updateAttribute(aid, {
        name: get('name'), icon: get('icon'), tag: get('tag'), color: get('color')
      });
      if (!res.ok) { msg('保存失败：' + reasonText(res.reason), 'bad'); return; }
      render();
      msg('已保存属性「' + res.attribute.name + '」', 'ok');
      return;
    }

    // 分类：改名 / 删除
    if (btn.hasAttribute('data-rencat')) { startRenameCat(btn.getAttribute('data-rencat')); return; }

    if (btn.hasAttribute('data-delcat')) {
      var cid = btn.getAttribute('data-delcat');
      var c = store.getState().categories.filter(function (x) { return x.id === cid; })[0];
      if (!c) return;
      var n = store.getState().habits.filter(function (h) { return h.categoryId === cid; }).length;
      var tip = n ? '删除分类「' + c.name + '」？它下面的 ' + n + ' 个任务会变成「未分类」，任务本身不删。'
                  : '删除分类「' + c.name + '」？';
      if (!window.confirm(tip)) return;
      store.removeCategory(cid);
      if (editingId) {
        var cur = store.getState().habits.filter(function (x) { return x.id === editingId; })[0];
        syncCatOptions(cur ? (cur.categoryId || '') : '');
      }
      render();
      msg('已删除分类「' + c.name + '」', 'ok');
      return;
    }

    // 新增分类
    if (btn.id === 'btnAddCat') {
      var res2 = store.addCategory($('catAttr').value, $('catName').value);
      if (!res2.ok) { msg('添加失败：' + reasonText(res2.reason), 'bad'); return; }
      $('catName').value = '';
      if (editingId) syncCatOptions($('fCat').value);
      render();
      msg('已添加分类「' + res2.category.name + '」', 'ok');
      return;
    }

    // 打卡记录：快捷时间段 / 清空
    if (btn.hasAttribute('data-quick')) { recQuick(btn.getAttribute('data-quick')); return; }
    if (btn.id === 'btnRecClear') {
      recFilter = { attrId: '', categoryId: '', habitId: '', from: '', to: '' };
      $('rFrom').value = '';
      $('rTo').value = '';
      renderRecords();
      return;
    }

    // 页面文案
    if (btn.id === 'btnBrandSave') {
      var bres = store.updateBranding({ title: $('bTitle').value, subtitle: $('bSub').value });
      if (!bres.ok) { msg('保存失败：标题不能为空', 'bad'); return; }
      renderBrandForm();
      msg('文案已保存，打卡页刷新即生效', 'ok');
      return;
    }
    if (btn.id === 'btnBrandReset') {
      store.resetBranding();
      renderBrandForm();
      msg('已恢复默认文案', 'ok');
      return;
    }

    // Tab
    if (btn.hasAttribute('data-tab')) {
      var tab = btn.getAttribute('data-tab');
      Array.prototype.forEach.call($('tabs').children, function (b) { b.classList.toggle('on', b === btn); });
      Array.prototype.forEach.call(document.querySelectorAll('.pane'), function (p) {
        p.classList.toggle('on', p.getAttribute('data-pane') === tab);
      });
      return;
    }

    // 数据
    if (btn.id === 'btnExport') {
      var blob = new Blob([store.exportJson()], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'reborn-backup-' + R.getDayKey(new Date()).replace(/-/g, '') + '.json';
      a.click();
      URL.revokeObjectURL(a.href);
      msg('已导出 ' + a.download, 'ok');
      return;
    }
    if (btn.id === 'btnImport') { $('fileInput').click(); return; }
    if (btn.id === 'btnReset') {
      if (!window.confirm('重置会清空本机所有打卡数据，不可恢复。建议先导出备份。确认继续？')) return;
      store.reset();
      resetForm();
      render();
      msg('已重置为初始数据', 'ok');
      return;
    }
  });

  $('fileInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var res = store.importJson(String(reader.result));
      if (!res.ok) { msg('导入失败：' + reasonText(res.reason), 'bad'); return; }
      resetForm();
      render();
      msg('导入成功：' + res.habits + ' 个任务、' + res.events + ' 条记录', 'ok');
    };
    reader.readAsText(f);
    e.target.value = '';
  });

  // 另一个标签页改了数据 → 直接重载，避免两边各显示一份旧状态
  window.addEventListener('storage', function (e) {
    if (e.key === store.STORAGE_KEY) window.location.reload();
  });

  /* ---------- 初始化 ---------- */

  // 打卡记录的筛选：改了就重画（只重画记录区，不动表单）
  ['rAttr', 'rCat', 'rHabit', 'rFrom', 'rTo'].forEach(function (id) {
    var el = $(id);
    if (!el) return;
    el.addEventListener('change', function () {
      recFilter.attrId = $('rAttr').value;
      recFilter.categoryId = $('rCat').value;
      recFilter.habitId = $('rHabit').value;
      recFilter.from = $('rFrom').value || '';
      recFilter.to = $('rTo').value || '';
      // 选了属性 / 分类后，原先选中的任务可能已不在候选里，由 fillRecSelects 自己纠正
      renderRecords();
    });
  });

  (function boot() {
    var md = '', ym = '', yd = '';
    for (var d = 1; d <= 31; d++) md += '<option value="' + d + '">' + d + ' 号</option>';
    for (var m = 1; m <= 12; m++) ym += '<option value="' + m + '">' + m + '</option>';
    $('fMonthDay').innerHTML = md;
    $('fYearMonth').innerHTML = ym;
    $('fYearDay').innerHTML = md;
    $('fMonthDay').value = 1;
    $('fYearMonth').value = 1;
    $('fYearDay').value = 1;

    store.init();
    buildEmojiPanel();
    render();
    resetForm();
  })();

  // 供同步模块在拉取到云端新数据后重绘页面
  window.RPG.admin = { render: render };
})();
