/* 人生 RPG · 同步面板（打卡页与后台页共用）
 * 顶栏放一个状态按钮，点开是配置/操作面板；同步成功后自动重绘当前页
 */
(function (root) {
  'use strict';

  var sync = root.RPG && root.RPG.sync;
  if (!sync) return;

  var mask = null;
  var body = null;
  var lastState = null;
  var working = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function rerenderPage() {
    var api = root.RPG.app || root.RPG.admin;
    if (api && typeof api.render === 'function') {
      try { api.render(); } catch (e) { /* 页面重绘失败不能影响同步 */ }
    }
  }

  /* ---------- 顶栏状态按钮 ---------- */

  function paint(s) {
    var btn = document.getElementById('btnSync');
    if (!btn) return;
    btn.className = 'sync-btn s-' + s.state;
    btn.innerHTML = '<i class="sdot"></i><span>' + esc(sync.describe(s)) + '</span>';
    btn.title = s.state === 'off'
      ? '点击开启手机与电脑的数据同步'
      : '仓库 ' + s.owner + '/' + s.repo + ' · 分支 ' + s.branch + ' · 点击管理';

    // 从「同步中」回到其他状态 = 一轮同步结束，把拉回来的数据画出来
    if (lastState === 'syncing' && s.state !== 'syncing') {
      rerenderPage();
      if (mask && !mask.hidden) renderBody();
    }
    lastState = s.state;
  }

  function setupButton() {
    var slot = document.querySelector('[data-sync-slot]');
    if (!slot) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnSync';
    btn.className = 'sync-btn s-off';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      open();
    });
    slot.appendChild(btn);
  }

  /* ---------- 面板 ---------- */

  function buildDialog() {
    mask = document.createElement('div');
    mask.className = 'sy-mask';
    mask.hidden = true;

    var dlg = document.createElement('div');
    dlg.className = 'sy-dlg';
    dlg.innerHTML =
      '<div class="sy-head">' +
        '<b>跨设备同步</b>' +
        '<button type="button" class="sy-x" data-sync-act="close" aria-label="关闭">×</button>' +
      '</div>' +
      '<div class="sy-body"></div>';

    body = dlg.querySelector('.sy-body');
    mask.appendChild(dlg);
    document.body.appendChild(mask);

    mask.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target === mask) close();
    });

    dlg.addEventListener('click', function (e) {
      e.stopPropagation();
      var btn = e.target.closest ? e.target.closest('[data-sync-act]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-sync-act');
      if (act === 'close') close();
      else if (act === 'enable') enable();
      else if (act === 'now') manualSync();
      else if (act === 'off') askDisconnect();
    });
  }

  function open() {
    if (!mask) buildDialog();
    mask.hidden = false;
    renderBody();
    var first = body.querySelector('input');
    if (first) first.focus();
  }

  function close() {
    if (mask) mask.hidden = true;
  }

  function setErr(text, cls) {
    var box = body.querySelector('.sy-err');
    if (!box) return;
    box.textContent = text || '';
    box.className = 'sy-err' + (text ? ' show' : '') + (cls ? ' ' + cls : '');
  }

  function renderBody() {
    if (!body) return;
    var s = sync.getStatus();
    body.innerHTML = s.configured ? bodyConfigured(s) : bodySetup(s);
  }

  function bodySetup(s) {
    return '' +
      '<p class="sy-lead">手机和电脑读写同一份数据。数据存在你自己的 <b>GitHub 私有仓库</b>里，打卡记录不会公开，也不经过任何第三方服务。</p>' +

      '<label class="sy-f">' +
        '<span>数据仓库（用户名/仓库名）</span>' +
        '<input id="syRepo" value="' + esc(s.owner && s.repo ? s.owner + '/' + s.repo : '') + '" placeholder="alienwarewu-max/reborn-data" autocomplete="off" spellcheck="false">' +
      '</label>' +

      '<label class="sy-f">' +
        '<span>访问令牌 token</span>' +
        '<input id="syToken" type="password" value="" placeholder="github_pat_…" autocomplete="off" spellcheck="false">' +
      '</label>' +

      '<div class="sy-row">' +
        '<label class="sy-f sy-branch"><span>分支</span><input id="syBranch" value="' + esc(s.branch) + '" autocomplete="off" spellcheck="false"></label>' +
        '<label class="sy-f sy-branch"><span>文件名</span><input id="syPath" value="' + esc(s.path) + '" autocomplete="off" spellcheck="false"></label>' +
      '</div>' +

      '<div class="sy-err"></div>' +

      '<div class="sy-acts">' +
        '<button type="button" class="primary" data-sync-act="enable">启用同步</button>' +
      '</div>' +

      '<details class="sy-help">' +
        '<summary>怎么拿到 token（约 2 分钟）</summary>' +
        '<ol>' +
          '<li>手机或电脑打开 <code>github.com/settings/personal-access-tokens/new</code></li>' +
          '<li>Token name 随便填（如 <code>reborn-sync</code>），Expiration 选个够长的（如 1 年）</li>' +
          '<li>Repository access 选 <b>Only select repositories</b> → 勾上你的数据仓库</li>' +
          '<li>Permissions → <b>Contents</b> 设为 <b>Read and write</b>（其余都不用给）</li>' +
          '<li>Generate token，复制 <code>github_pat_…</code> 到这里粘贴</li>' +
        '</ol>' +
        '<p class="sy-tip">token 只存在这台设备的浏览器里，不会写进导出备份，也不会上传到仓库。换设备要各自填一次。</p>' +
      '</details>';
  }

  function bodyConfigured(s) {
    var desc = sync.describe(s);
    var cls = s.state === 'error' ? 'bad' : (s.state === 'pending' || s.state === 'conflict' ? 'warn' : 'ok');
    var when = s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString() : '还没成功同步过';
    var lines = (typeof sync.logText === 'function' ? sync.logText() : []).slice(-12).reverse();
    var logHtml = lines.length
      ? '<details class="sy-log"><summary>同步记录（最近 ' + lines.length + ' 条）</summary>' +
          '<pre>' + lines.map(esc).join('\n') + '</pre></details>'
      : '';
    return '' +
      '<div class="sy-state ' + cls + '">' + esc(desc) + '</div>' +
      '<div class="sy-meta">' +
        '<div><span>仓库</span><b>' + esc(s.owner + '/' + s.repo) + '</b></div>' +
        '<div><span>分支 / 文件</span><b>' + esc(s.branch + ' / ' + s.path) + '</b></div>' +
        '<div><span>最后同步</span><b>' + esc(when) + '</b></div>' +
      '</div>' +
      '<div class="sy-err' + (s.lastError ? ' show' : '') + '">' + esc(s.lastError || '') + '</div>' +
      '<div class="sy-acts">' +
        '<button type="button" class="primary" data-sync-act="now">立即同步</button>' +
        '<button type="button" class="danger" data-sync-act="off">断开</button>' +
      '</div>' +
      '<p class="sy-tip">打卡、改任务、兑换心愿后会自动上传（约 2 秒延迟）。切换回这个页面时会自动拉取一次最新数据。</p>' +
      logHtml;
  }

  /* ---------- 操作 ---------- */

  function val(id) {
    var el = body.querySelector('#' + id);
    return el ? el.value : '';
  }

  function enable() {
    if (working) return;
    var repo = val('syRepo');
    var token = val('syToken');
    if (!repo.trim()) { setErr('请填写数据仓库'); return; }
    if (!token.trim()) { setErr('请填写 token'); return; }

    working = true;
    setErr('正在验证…');
    var btn = body.querySelector('[data-sync-act="enable"]');
    if (btn) { btn.disabled = true; btn.textContent = '验证中…'; }

    sync.configure({ repo: repo, token: token, branch: val('syBranch'), path: val('syPath') })
      .then(function (r) {
        working = false;
        if (!r.ok) {
          setErr(r.message || '启用失败');
          if (btn) { btn.disabled = false; btn.textContent = '启用同步'; }
          return null;
        }
        renderBody();
        setErr('仓库连上了，正在做第一次同步…');
        return sync.syncNow({ force: true }).then(function (res) {
          if (!res.ok && res.reason === 'error') {
            setErr('首次同步失败：' + (res.error || '未知原因') + '（配置已保存，稍后会自动重试）');
          } else if (!r.private) {
            setErr('提示：这个仓库是公开的，打卡数据会被别人看到，建议换成私有仓库。', 'warn');
          } else {
            close();
          }
        });
      })
      .catch(function (e) {
        working = false;
        setErr('出错了：' + (e && e.message ? e.message : String(e)));
      });
  }

  function manualSync() {
    if (working) return;
    working = true;
    var btn = body.querySelector('[data-sync-act="now"]');
    if (btn) { btn.disabled = true; btn.textContent = '同步中…'; }
    sync.syncNow({ force: true }).then(function (res) {
      working = false;
      renderBody();
      if (res.reason === 'conflict') setErr('云端刚被另一台设备写过，已在后台错峰重试，通常几秒内自动完成', 'warn');
      else if (!res.ok && res.reason === 'error') setErr('同步失败：' + (res.error || '未知原因'));
      else if (res.ok) setErr(res.pushed ? '已合并并上传' : '已是最新', 'ok');
      else if (res.reason === 'busy') setErr('正在同步中，请稍候再试', 'warn');
    });
  }

  function askDisconnect() {
    if (!window.confirm('断开同步？本机数据会保留，之后的改动不再上传。')) return;
    sync.disconnect();
    renderBody();
  }

  /* ---------- 启动 ---------- */

  function boot() {
    setupButton();
    sync.onStatus(paint);
    paint(sync.getStatus());
    sync.start();

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mask && !mask.hidden) close();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.RPG.syncUI = { open: open, close: close };
})(typeof globalThis !== 'undefined' ? globalThis : this);
