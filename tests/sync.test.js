/* 人生 RPG · 跨设备同步测试（零依赖，node tests/sync.test.js）
 * 覆盖：合并规则（事件并集 / 配置取新 / 新设备不被默认数据覆盖）、
 *       GitHub 通道（读、写、空仓库、409 冲突重试、错误翻译）、base64 中文往返
 */
'use strict';

var path = require('path');

/* ---------- 先把浏览器环境补齐，再加载模块 ---------- */

var lsData = {};
globalThis.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsData, k) ? lsData[k] : null; },
  setItem: function (k, v) { lsData[k] = String(v); },
  removeItem: function (k) { delete lsData[k]; }
};

// 可控的 GitHub 假服务：模拟 contents 读写与 sha 冲突
var fake = { file: null, sha: null, privateRepo: true, getStatus: 200, failPutOnce: false, calls: [] };

function b64(s) {
  var bytes = new TextEncoder().encode(s);
  var bin = '';
  for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

globalThis.fetch = function (url, opts) {
  var method = (opts && opts.method) || 'GET';
  fake.calls.push(method + ' ' + String(url).replace('https://api.github.com', ''));
  var json = function (status, body) {
    return Promise.resolve({
      status: status, ok: status >= 200 && status < 300,
      text: function () { return Promise.resolve(JSON.stringify(body)); }
    });
  };

  if (method === 'GET' && /\/contents\//.test(url)) {
    if (fake.getStatus !== 200) return json(fake.getStatus, { message: 'nope' });
    if (!fake.file) return json(404, { message: 'Not Found' });
    return json(200, { content: b64(fake.file), sha: fake.sha });
  }

  if (method === 'PUT' && /\/contents\//.test(url)) {
    var body = JSON.parse(opts.body);
    if (fake.always409) return json(409, { message: 'sha mismatch' });
    if (fake.failPutOnce) { fake.failPutOnce = false; return json(409, { message: 'sha mismatch' }); }
    if (fake.sha && body.sha !== fake.sha) return json(409, { message: 'sha mismatch' });
    fake.file = Buffer.from(body.content, 'base64').toString('utf8');
    fake.sha = 'sha-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    return json(201, { content: { sha: fake.sha } });
  }

  if (method === 'GET' && /\/repos\/[^\/]+\/[^\/]+$/.test(url)) {
    return json(200, { private: fake.privateRepo, full_name: 'alienwarewu-max/reborn-data' });
  }
  return json(404, { message: 'unhandled ' + method + ' ' + url });
};

require(path.join(__dirname, '..', 'assets', 'rules.js'));
require(path.join(__dirname, '..', 'assets', 'seed.js'));
var store = require(path.join(__dirname, '..', 'assets', 'store.js'));
var sync = require(path.join(__dirname, '..', 'assets', 'sync.js'));

var pass = 0, fail = 0, failures = [];
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' → ' + detail : '')); }
}
function eq(name, actual, expected) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(name, a === e, 'actual=' + a + ' expected=' + e);
}
function group(t) { console.log('\n[' + t + ']'); }
function at(y, m, d, h) { return new Date(y, m - 1, d, h === undefined ? 10 : h, 0, 0); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* ================================================================ */
group('1. 配置时间戳：打卡不动配置，改任务才动');

var freshSeed = globalThis.RPG.seed.createState;
eq('出厂数据 configUpdatedAt = 0（新设备不会被默认任务覆盖云端）', freshSeed(at(2026, 12, 7)).configUpdatedAt, 0);

store.reset(at(2026, 12, 7));
var afterReset = store.getState().configUpdatedAt;
ok('主动重置会打真实时间戳（否则重置结果会被云端旧配置盖回去）', afterReset > 0);

store.checkin('h-sport', at(2026, 12, 7, 10));
eq('打卡后配置时间戳不变（打卡属于事件流）', store.getState().configUpdatedAt, afterReset);

var beforeCfg = Date.now();
store.addHabit({ title: '新习惯', xp: 20, attrId: 'health' });
ok('新建任务后带上真实时间戳', store.getState().configUpdatedAt >= beforeCfg);

/* ================================================================ */
group('2. 合并：事件取并集，配置取更新的一侧');

store.reset(at(2026, 12, 7));
store.checkin('h-sport', at(2026, 12, 7, 10));
var deviceA = clone(store.getState());          // 电脑：打了一次卡

store.reset(at(2026, 12, 7));
store.checkin('h-read', at(2026, 12, 7, 11));
var deviceB = clone(store.getState());          // 手机：也打了一次卡（不同任务）

var m1 = store.mergeStates(deviceA, deviceB);
eq('两端事件并集 = 2 条', m1.mergedEventCount, 2);
eq('本地视角看到 1 条远端新增', m1.remoteOnlyEvents, 1);
ok('两条事件都在结果里', m1.state.events.some(function (e) { return e.habitId === 'h-sport'; }) &&
  m1.state.events.some(function (e) { return e.habitId === 'h-read'; }));

var m2 = store.mergeStates(deviceB, deviceA);
eq('反过来合并同样是 2 条（幂等）', m2.mergedEventCount, 2);

// 同一事件两端都有 → 不重复
var m3 = store.mergeStates(deviceA, clone(deviceA));
eq('同一份数据合并 = 原样', m3.mergedEventCount, 1);
eq('没有远端新增', m3.remoteOnlyEvents, 0);

/* 配置时间戳比较 */
var older = clone(deviceA); older.configUpdatedAt = 1000;
older.player.name = '旧名字';
var newer = clone(deviceB); newer.configUpdatedAt = 2000;
newer.player.name = '新名字';

eq('远端更新 → 采用远端配置', store.mergeStates(older, newer).state.player.name, '新名字');
eq('本地更新 → 保留本地配置', store.mergeStates(newer, older).state.player.name, '新名字');
eq('配置来源标记正确', store.mergeStates(older, newer).configSrc, 'remote');

var noStamp = clone(newer); delete noStamp.configUpdatedAt;
eq('缺失时间戳视为 0，不会覆盖有时间的远端', store.mergeStates(noStamp, newer).state.player.name, '新名字');

/* ================================================================ */
group('3. 新设备首次同步：云端配置不能被出厂示例任务盖掉');

var fresh = { createState: globalThis.RPG.seed.createState };
var newDevice = fresh.createState(at(2026, 12, 7));      // 手机上刚打开，configUpdatedAt = 0

store.reset(at(2026, 12, 6));
store.addHabit({ title: '电脑上真在用的习惯', xp: 45, attrId: 'study' });
store.updatePlayer({ name: '吴先生' });
var cloud = clone(store.getState());

var m4 = store.mergeStates(newDevice, cloud);
eq('新设备采用云端配置', m4.configSrc, 'remote');
eq('玩家名以云端为准', m4.state.player.name, '吴先生');
ok('云端新建的任务保留', m4.state.habits.some(function (h) { return h.title === '电脑上真在用的习惯'; }));
ok('出厂示例任务没有把云端任务挤掉', m4.state.habits.length >= cloud.habits.length);

/* ================================================================ */
group('4. GitHub 通道：读 / 写 / 空仓库 / 冲突重试');

fake.file = null; fake.sha = null; fake.getStatus = 200; fake.failPutOnce = false; fake.calls = [];

var repo = sync.parseRepoInput('https://github.com/alienwarewu-max/reborn-data.git');
eq('网址形式解析', [repo.owner, repo.repo], ['alienwarewu-max', 'reborn-data']);
eq('owner/repo 形式解析', sync.parseRepoInput('  alienwarewu-max/reborn-data  ').repo, 'reborn-data');
eq('带斜杠结尾也能解析', sync.parseRepoInput('alienwarewu-max/reborn-data/').owner, 'alienwarewu-max');
eq('乱七八糟的输入被拒', sync.parseRepoInput('reborn-data'), null);

eq('中文 base64 往返', sync._internal.b64decode(sync._internal.b64encode('打卡 +50 XP ✓')), '打卡 +50 XP ✓');
eq('错误翻译 401', sync._internal.explain({ status: 401 }), 'token 无效或已过期，请重新生成');
eq('错误翻译 404', /找不到仓库/.test(sync._internal.explain({ status: 404 })), true);

/* 主流程：先配置，云端为空 → 应把本地整份推上去 */
store.reset(at(2026, 12, 7));
store.checkin('h-sport', at(2026, 12, 7, 10));

sync.configure({ repo: 'alienwarewu-max/reborn-data', token: 'github_pat_abcdefghijklmnopqrst' }).then(function (c) {
  eq('配置成功（仓库探测通过）', c.ok, true);
  eq('识别为私有仓库', c.private, true);

  return sync.syncNow();
}).then(function (r) {
  eq('首次同步成功', r.ok, true);
  eq('云端为空时执行了上传', r.pushed, true);
  ok('云端文件已写入', !!fake.file);
  eq('云端数据含 1 条打卡', JSON.parse(fake.file).data.events.length, 1);

  // 另一端（模拟另一台设备）往云端加一条打卡
  var cloudState = JSON.parse(fake.file).data;
  cloudState.events.push({
    id: 'e-remote-1', ts: new Date(at(2026, 12, 7, 20)).toISOString(), day: '2026-12-07',
    periodKey: 'D:2026-12-07', type: 'checkin', habitId: 'h-read', attrId: 'study', xp: 40, coins: 4
  });
  fake.file = JSON.stringify({ app: 'reborn-life-rpg', version: 2, data: cloudState });
  fake.sha = 'sha-remote-1';

  return sync.syncNow();
}).then(function (r) {
  eq('第二次同步成功', r.ok, true);
  eq('本地并入远端打卡 → 共 2 条', store.getState().events.length, 2);
  ok('远端那条确实落地本地', store.getState().events.some(function (e) { return e.id === 'e-remote-1'; }));

  // 冲突：云端被抢先写过（sha 不一致）→ 应重试一次并最终成功
  var before = fake.calls.length;
  fake.sha = 'sha-changed-by-other-device';
  return sync.syncNow().then(function (r2) {
    eq('冲突后重试成功', r2.ok, true);
    ok('确实发生了重试请求', fake.calls.length > before);
  });
}).then(function () {
  /* 云端配置更新 + 本地有新打卡：合并结果必须同时落回本地
   * （否则推上去的那份和本地不一致，下次同步又判成有差异，两台设备来回死推） */
  var cloudState = JSON.parse(fake.file).data;
  cloudState.configUpdatedAt = Date.now() + 1000;
  cloudState.player.name = '云端改名';
  fake.file = JSON.stringify({ app: 'reborn-life-rpg', version: 2, data: cloudState });
  fake.sha = 'sha-cloud-cfg';

  store.checkin('h-sport', at(2026, 12, 8, 10));      // 本地也加一条 → 这次必须先合并再推
  return sync.syncNow().then(function (r) {
    eq('本地有新打卡时同步成功', r.ok, true);
    eq('云端更新的配置落地本地', store.getState().player.name, '云端改名');
    eq('推上去的那份与本地一致', JSON.parse(fake.file).data.player.name, '云端改名');

    var again = fake.calls.length;
    return sync.syncNow().then(function (r2) {
      eq('本地与云端已一致 → 不再重复上传', JSON.parse(fake.file).data.events.length, store.getState().events.length);
      ok('第二次同步没有写请求', fake.calls.slice(again).every(function (c) { return c.indexOf('PUT') !== 0; }));
    });
  });
}).then(function () {
  /* 连续冲突耗尽：应归为「冲突」而不是「失败」，且不落红色错误 */
  store.checkin('h-read', at(2026, 12, 8, 11));   // 造一条待推送的差异，否则压根不会触发写冲突
  fake.always409 = true;
  return sync.syncNow().then(function (r) {
    fake.always409 = false;
    eq('冲突耗尽后返回原因 conflict', r.reason, 'conflict');
    eq('状态不落到 error', sync.getStatus().state === 'error', false);
    eq('不写入错误文案（避免吓人）', sync.getStatus().lastError, null);
    eq('状态显示为等待对端', sync.getStatus().state, 'conflict');
  });
}).then(function () {
  /* 网络失败与错误翻译 */
  fake.getStatus = 401;
  return sync.syncNow();
}).then(function (r) {
  eq('鉴权失败被识别', r.ok, false);
  eq('状态转为 error', sync.getStatus().state, 'error');
  ok('错误信息可读', /token 无效|已过期/.test(sync.getStatus().lastError));

  fake.getStatus = 200;
  sync.disconnect();
  eq('断开后回到未配置', sync.getStatus().configured, false);
  eq('断开顺带清掉 token', lsData['reborn.sync.v1'] === undefined, true);

  sync._internal;   // 保持引用，避免 lint 误报未使用
  report();
}).catch(function (e) {
  console.log('\n  测试过程抛出异常：' + (e && e.stack ? e.stack : e));
  fail++;
  report();
});

function report() {
  console.log('\n────────────────────────────');
  if (failures.length) {
    console.log('失败明细：');
    failures.forEach(function (f) { console.log('  · ' + f); });
  }
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
}
