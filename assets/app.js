/* 人生 RPG · P1 自检页逻辑
 * 这一层的目的是验证数据层在浏览器里跑得通，视觉在 P2 重做。
 */
(function () {
  'use strict';

  var R = window.RPG.rules;
  var store = window.RPG.store;

  var $ = function (id) { return document.getElementById(id); };
  var out = $('out');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function log(text, cls) {
    out.innerHTML = '<span class="' + (cls || '') + '">' + esc(text) + '</span>';
  }

  /* ---------- 渲染 ---------- */

  function render() {
    store.init();
    var d = store.getDerived();
    var today = store.getToday();
    var sprint = store.getSprint();

    $('sTotal').innerHTML = d.totalXp + '<small>今日 +' + d.todayXp + '</small>';
    $('sCoins').innerHTML = d.coins + '<small>币</small>';
    $('sDays').innerHTML = d.activeDays + '<small>天</small>';
    $('sToday').innerHTML = today.doneCount + '/' + today.total;
    $('pLv').innerHTML = '<b>Lv.' + d.level + '</b> · 总等级';
    renderPlayer();

    if (sprint) {
      $('sprintCard').style.display = 'block';
      $('sprintNum').textContent = sprint.done + '/' + sprint.total + ' 次';
      $('sprintBar').style.width = Math.min(100, sprint.percent) + '%';
      $('sprintLeft').textContent = sprint.ended
        ? '已结束 · 达成 ' + sprint.percent + '%'
        : '剩 ' + sprint.daysLeft + ' 天 · ' + sprint.percent + '%';
    } else {
      $('sprintCard').style.display = 'none';
    }

    $('attrList').innerHTML = d.attributes.map(function (a) {
      return '' +
        '<div class="row">' +
          '<span>' + a.icon + '</span>' +
          '<div class="name">' + esc(a.name) +
            '<span class="tag">Lv.' + a.level + '</span>' +
            '<div class="meta">' + a.xpInLevel + '/' + a.need + ' XP</div>' +
          '</div>' +
          '<div style="width:88px"><div class="bar"><i style="width:' + a.percent +
            '%;background:' + a.color + '"></i></div></div>' +
        '</div>';
    }).join('');

    $('taskList').innerHTML = today.main.map(function (i) {
      var h = i.habit;
      var label = R.recurrenceLabel(h.recurrence);
      var tag = '';
      if (i.isPeriodic) {
        if (i.locked) tag = '<span class="tag">' + esc(label) + ' · 建议日 ' + esc((i.openFrom || '').slice(5)) + '</span>';
        else if (i.isSuggestedToday) tag = '<span class="tag warn">' + esc(label) + ' · 今天</span>';
        else if (i.byRange) tag = '<span class="tag">' + esc(label) + ' · 区间内</span>';
        else tag = '<span class="tag">' + esc(label) + '</span>';
      }
      var doneTag = i.done ? '<span class="tag">已完成</span>' : '';
      var btn;
      if (i.done) btn = '<button data-act="uncheck" data-id="' + h.id + '">撤销</button>';
      else if (i.locked) btn = '<button disabled title="建议日 ' + esc(i.openFrom || '') + ' 起才能打卡">未到建议日</button>';
      else btn = '<button data-act="checkin" data-id="' + h.id + '">打卡</button>';
      var meta = esc(attrName(h.attrId)) + ' · ' + esc(label);
      if (h.activeFrom || h.activeTo) {
        meta += ' · 区间 ' + esc(h.activeFrom || '不限') + '~' + esc(h.activeTo || '不限');
      }
      return '' +
        '<div class="row' + (i.done ? ' done' : '') + (i.locked ? ' locked' : '') + '" data-habit="' + h.id + '">' +
          '<span>' + (h.icon || '📌') + '</span>' +
          '<div class="name">' + esc(h.title) + tag + doneTag +
            '<div class="meta">' + meta + '</div>' +
          '</div>' +
          '<span class="xp">' + (i.done ? '已入账' : '+' + h.xp + ' XP') + '</span>' +
          btn +
        '</div>';
    }).join('');
    if (today.folded.length) {
      $('foldedWrap').style.display = 'block';
      $('foldedHead').textContent = '其他周期任务 (' + today.folded.length + ')';
      $('foldedList').innerHTML = today.folded.map(function (i) {
        return '<div class="row locked">' +
          '<div class="name">' + esc(i.habit.title) +
            '<div class="meta">' + esc(R.recurrenceLabel(i.habit.recurrence)) +
            ' · 建议 ' + esc(i.suggestedOn || '-') + '</div></div>' +
          '<span class="xp">+' + i.habit.xp + ' XP</span>' +
          '<button disabled title="建议日 ' + esc(i.openFrom || '') + ' 起才能打卡">未到建议日</button>' +
        '</div>';
      }).join('');
    } else {
      $('foldedWrap').style.display = 'none';
    }
  }

  function attrName(id) {
    var a = store.getState().attributes.filter(function (x) { return x.id === id; })[0];
    return a ? a.name : id;
  }

  /* ---------- 角色：头像与名称 ---------- */

  function renderPlayer() {
    var p = store.getState().player || {};
    var name = p.name || '玩家';
    $('pName').textContent = name;
    $('avaFallback').textContent = name.slice(0, 1);
    var img = $('avaImg');
    if (p.avatar) {
      if (img.getAttribute('src') !== p.avatar) img.src = p.avatar;
      img.hidden = false;
      $('avaFallback').hidden = true;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
      $('avaFallback').hidden = false;
    }
  }

  // 头像统一缩到 192px 正方形（居中裁切）+ JPEG 0.82，避免 dataURL 撑爆 localStorage
  function shrinkToAvatar(src, cb) {
    var img = new Image();
    img.onload = function () {
      var side = Math.min(img.width, img.height);
      var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
      var out = 192;
      var cv = document.createElement('canvas');
      cv.width = out; cv.height = out;
      var ctx = cv.getContext('2d');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
      try { cb(cv.toDataURL('image/jpeg', 0.82)); } catch (e) { cb(null); }
    };
    img.onerror = function () { cb(null); };
    img.src = src;
  }

  function editName() {
    var box = $('pName');
    if (box.querySelector('input')) return;
    var cur = (store.getState().player || {}).name || '';
    box.innerHTML = '<input class="nameIn" maxlength="12" value="' + esc(cur) + '">';
    var inp = box.querySelector('input');
    inp.focus();
    inp.select();

    var done = false;
    function commit(accept) {
      if (done) return;
      done = true;
      if (!accept) { renderPlayer(); return; }
      var res = store.updatePlayer({ name: inp.value });
      renderPlayer();
      if (!res.ok) log('改名失败：' + (REASON_TEXT[res.reason] || res.reason), 'bad');
      else log('已改名为「' + res.player.name + '」', 'ok');
    }
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    });
    inp.addEventListener('blur', function () { commit(true); });
  }

  /* ---------- 交互 ---------- */

  var REASON_TEXT = {
    'locked': '还没到建议日，不能提前打卡',
    'inactive': '任务当前不在生效区间内',
    'already': '这个周期已经打过卡了',
    'disabled': '任务已停用',
    'no-habit': '任务不存在',
    'not-checked': '还没有打卡记录',
    'expired': '只能撤销当天的打卡',
    'empty-name': '名称不能为空',
    'avatar-too-large': '头像文件太大，换一张小一点的',
    'bad-avatar': '头像格式不支持'
  };

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
    if (btn) {
      var id = btn.getAttribute('data-id');
      var act = btn.getAttribute('data-act');
      var res = act === 'checkin' ? store.checkin(id) : store.uncheck(id);
      if (!res.ok) log('操作失败：' + (REASON_TEXT[res.reason] || res.reason), 'bad');
      else if (act === 'checkin') {
        var msg = '打卡成功 +' + res.xp + ' XP' + (res.coins ? '、+' + res.coins + ' 金币' : '');
        if (res.levelUps.length) msg += ' ｜ LEVEL UP！' + res.levelUps.map(function (l) { return 'Lv.' + l.level + ' +' + l.coins + '币'; }).join('，');
        log(msg, 'ok');
      } else {
        log('已撤销 −' + res.revertedXp + ' XP（升级币不回收）', 'ok');
      }
      render();
      return;
    }

    var id2 = e.target && e.target.id;
    var hit = e.target && e.target.closest ? e.target.closest('#btnAvatar, #pName') : null;
    if (hit) {
      if (hit.id === 'btnAvatar') { $('avatarInput').click(); return; }
      editName();
      return;
    }
    if (id2 === 'btnCheck') {
      var sc = store.selfCheck();
      log(sc.ok
        ? '自检通过 · ' + sc.dayKey + ' · 今日 ' + sc.today.doneCount + '/' + sc.today.total +
          ' · 金币 ' + sc.derived.coins + ' · 冲刺 ' + (sc.sprint ? sc.sprint.done + '/' + sc.sprint.total : '未启用')
        : '自检发现问题：\n' + sc.problems.join('\n'), sc.ok ? 'ok' : 'bad');
    }
    if (id2 === 'btnExport') {
      var blob = new Blob([store.exportJson()], { type: 'application/json' });
      var a = document.createElement('a');
      var d = new Date();
      a.href = URL.createObjectURL(blob);
      a.download = 'reborn-backup-' + R.getDayKey(d).replace(/-/g, '') + '.json';
      a.click();
      URL.revokeObjectURL(a.href);
      log('已导出 ' + a.download, 'ok');
    }
    if (id2 === 'btnImport') $('fileInput').click();
    if (id2 === 'btnSprint') {
      var st = store.getState();
      var today2 = R.getDayKey(new Date());
      var yearEnd = R.getDayKey(new Date()).slice(0, 4) + '-12-31';
      var res2 = store.setSprint({ enabled: true, title: '今年剩余冲刺', startDay: today2, endDay: yearEnd, habitIds: [] });
      if (!res2.ok) log('设置失败：' + res2.reason, 'bad');
      else {
        store.syncSprintHabits();
        var sp = store.getSprint();
        log('冲刺已建：' + sp.startDay + ' → ' + sp.endDay + '，目标 ' + sp.total + ' 次（' + st.habits.filter(function (h) { return h.enabled; }).length + ' 个任务）', 'ok');
      }
      render();
    }
    if (id2 === 'btnReset') {
      if (window.confirm('确认清空本机所有打卡数据？此操作不可恢复，建议先导出备份。')) {
        store.reset();
        log('已重置为初始数据', 'ok');
        render();
      }
    }
  });

  $('fileInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var res = store.importJson(String(reader.result));
      log(res.ok ? '导入成功：' + res.habits + ' 个任务、' + res.events + ' 条记录' : '导入失败：' + res.reason, res.ok ? 'ok' : 'bad');
      render();
    };
    reader.readAsText(f);
    e.target.value = '';
  });

  $('avatarInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.type && f.type.indexOf('image/') !== 0) { log('请选择图片文件（jpg / png / webp）', 'bad'); e.target.value = ''; return; }
    var reader = new FileReader();
    reader.onload = function () {
      shrinkToAvatar(String(reader.result), function (dataUrl) {
        if (!dataUrl) { log('头像处理失败，换一张图试试', 'bad'); return; }
        var res = store.updatePlayer({ avatar: dataUrl });
        renderPlayer();
        if (!res.ok) log('头像保存失败：' + (REASON_TEXT[res.reason] || res.reason), 'bad');
        else log('头像已更新（' + Math.round(dataUrl.length / 1024) + ' KB，存在本机浏览器）', 'ok');
      });
    };
    reader.readAsDataURL(f);
    e.target.value = '';
  });

  // 后台页（admin.html）改了任务/分类 → 本页重载，避免两边各显示一份旧状态
  window.addEventListener('storage', function (e) {
    if (e.key === store.STORAGE_KEY) window.location.reload();
  });

  /* ---------- 右上角时钟 ---------- */

  var WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var lastDayKey = null;

  function tickClock() {
    var d = new Date();
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    $('clkTime').textContent = p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());

    var bizKey = R.getDayKey(d);
    var calKey = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    var text = bizKey + ' ' + WEEK_CN[d.getDay()];
    if (bizKey !== calKey) text += ' · 业务日';
    $('clkDate').textContent = text;

    // 跨过 04:00 自动换天：日期一变就重算列表，不用手动刷新
    if (lastDayKey && lastDayKey !== bizKey) render();
    lastDayKey = bizKey;
  }

  window.RPG.app = { render: render };
  render();
  tickClock();
  setInterval(tickClock, 1000);
})();
