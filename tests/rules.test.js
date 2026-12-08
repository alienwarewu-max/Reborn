/* 人生 RPG · 规则与数据层测试（零依赖，node tests/rules.test.js） */
'use strict';

var path = require('path');
require(path.join(__dirname, '..', 'assets', 'rules.js'));
require(path.join(__dirname, '..', 'assets', 'seed.js'));
var store = require(path.join(__dirname, '..', 'assets', 'store.js'));

var rules = globalThis.RPG.rules;
var seed = globalThis.RPG.seed;

var pass = 0, fail = 0, failures = [];

function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (detail ? ' → ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' → ' + detail : '')); }
}
function eq(name, actual, expected) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(name, a === e, 'actual=' + a + ' expected=' + e);
}
function group(title) { console.log('\n[' + title + ']'); }

function at(y, m, d, h, mi) { return new Date(y, m - 1, d, h || 10, mi || 0, 0); }

/* ---------------------------------------------------------------- */
group('1. 业务日 04:00 边界');

eq('01:30 归前一天', rules.getDayKey(at(2026, 12, 8, 1, 30)), '2026-12-07');
eq('03:59 归前一天', rules.getDayKey(at(2026, 12, 8, 3, 59)), '2026-12-07');
eq('04:00 归当天', rules.getDayKey(at(2026, 12, 8, 4, 0)), '2026-12-08');
eq('23:59 归当天', rules.getDayKey(at(2026, 12, 7, 23, 59)), '2026-12-07');
eq('跨天天数 12-07→12-31', rules.daysBetween('2026-12-07', '2026-12-31'), 24);

/* ---------------------------------------------------------------- */
group('2. 等级公式（Lv.0 起步：0–99 = Lv.0，100–249 = Lv.1）');

var l0 = rules.levelFromXp(0);
eq('0 XP → Lv0 0/100', [l0.level, l0.xpInLevel, l0.need], [0, 0, 100]);

var l1 = rules.levelFromXp(100);
eq('100 XP → Lv1 0/150', [l1.level, l1.xpInLevel, l1.need], [1, 0, 150]);

var l145 = rules.levelFromXp(145);
eq('145 XP → Lv1 45/150（截图那档整体下移一级）', [l145.level, l145.xpInLevel, l145.need], [1, 45, 150]);

var l600 = rules.levelFromXp(600);
eq('600 XP → Lv3 150/250', [l600.level, l600.xpInLevel, l600.need], [3, 150, 250]);

eq('升级币 Lv1=60 / Lv2=70（Lv3=80 与截图一致）',
  [rules.levelUpCoins(1), rules.levelUpCoins(2), rules.levelUpCoins(3)], [60, 70, 80]);

/* ---------------------------------------------------------------- */
group('3. 周期键与 ISO 周');

eq('2026-12-07 是 W50', rules.getPeriodKey('2026-12-07', { type: 'weekly' }), 'W:2026-W50');
eq('2027-01-01 属 ISO 年 2026 第 53 周', rules.getPeriodKey('2027-01-01', { type: 'weekly' }), 'W:2026-W53');
eq('每日周期键', rules.getPeriodKey('2026-12-07', { type: 'daily' }), 'D:2026-12-07');
eq('每月周期键', rules.getPeriodKey('2026-12-07', { type: 'monthly' }), 'M:2026-12');
eq('每年周期键', rules.getPeriodKey('2026-12-07', { type: 'yearly' }), 'Y:2026');

var w1 = rules.enumeratePeriods('2026-12-07', '2026-12-31', { type: 'weekly' });
eq('12-07~12-31 覆盖 4 个 ISO 周', w1, ['W:2026-W50', 'W:2026-W51', 'W:2026-W52', 'W:2026-W53']);

var w2 = rules.enumeratePeriods('2026-12-20', '2027-01-10', { type: 'weekly' });
eq('跨年区间不重不漏（4 周）', w2.length, 4);
eq('跨年区间含 2027 第 1 周', w2.indexOf('W:2027-W01') >= 0, true);

var d1 = rules.enumeratePeriods('2026-12-07', '2026-12-31', { type: 'daily' });
eq('每日任务 25 天 = 25 个周期', d1.length, 25);

var m1 = rules.enumeratePeriods('2026-11-15', '2027-01-05', { type: 'monthly' });
eq('跨 3 个月 = 3 个周期', m1, ['M:2026-11', 'M:2026-12', 'M:2027-01']);

/* ---------------------------------------------------------------- */
group('4. 建议日与越界顺延');

eq('每月 31 号在 2 月顺延到 28 号', rules.suggestedDays('2026-02-10', { type: 'monthly', monthDay: 31 }), ['2026-02-28']);
eq('每年 2-29：本年已过则顺延到明年并取平年 2-28', rules.suggestedDays('2026-12-07', { type: 'yearly', yearMonth: 2, yearDay: 29 }), ['2027-02-28']);
eq('每年 3-15：本年未到则取本年', rules.suggestedDays('2026-03-01', { type: 'yearly', yearMonth: 3, yearDay: 15 }), ['2026-03-15']);
eq('每年 3-15：本年已过则顺延到明年', rules.suggestedDays('2026-12-07', { type: 'yearly', yearMonth: 3, yearDay: 15 }), ['2027-03-15']);
eq('每周一/周三 → 两个建议日', rules.suggestedDays('2026-12-09', { type: 'weekly', weekdays: [1, 3] }), ['2026-12-07', '2026-12-09']);
eq('每周未选周几 → 无建议日', rules.suggestedDays('2026-12-09', { type: 'weekly', weekdays: [] }), []);
eq('循环标签-每周', rules.recurrenceLabel({ type: 'weekly', weekdays: [1, 3] }), '每周·周一/周三');
eq('循环标签-每月', rules.recurrenceLabel({ type: 'monthly', monthDay: 15 }), '每月 15 号');
eq('循环标签-每年', rules.recurrenceLabel({ type: 'yearly', yearMonth: 3, yearDay: 15 }), '每年 3-15');

/* ---------------------------------------------------------------- */
group('5. 今日列表与折叠区（2026-12-07）');

var dayKey = '2026-12-07';
var state = seed.createState(at(2026, 12, 7, 10));
state.habits = [
  { id: 'x-daily',   attrId: 'health', title: '每天的事', xp: 50, order: 1, enabled: true, recurrence: { type: 'daily' } },
  { id: 'x-weekly',  attrId: 'health', title: '每周复盘', xp: 50, order: 2, enabled: true, recurrence: { type: 'weekly', weekdays: [3] } },
  { id: 'x-month1',  attrId: 'study',  title: '账单整理', xp: 50, order: 3, enabled: true, recurrence: { type: 'monthly', monthDay: 1 } },
  { id: 'x-month25', attrId: 'study',  title: '体检报告', xp: 50, order: 4, enabled: true, recurrence: { type: 'monthly', monthDay: 25 } },
  { id: 'x-year',    attrId: 'career', title: '年度体检', xp: 50, order: 5, enabled: true, recurrence: { type: 'yearly', yearMonth: 3, yearDay: 15 } },
  { id: 'x-off',     attrId: 'career', title: '停用的', xp: 50, order: 6, enabled: false, recurrence: { type: 'daily' } }
];

var today = rules.getTodayList(state, dayKey);
// 12-07 是周一：周任务建议日周三 → 锁定；每月 1 号已过 → 可补做；年度 3-15 已过 → 可补做且不折叠
eq('主列表 4 条（锁定项排在可打项之后）', today.main.map(function (i) { return i.habitId; }),
  ['x-daily', 'x-month1', 'x-year', 'x-weekly']);
eq('折叠区 1 条（每月 25 号还没到且超 15 天）', today.folded.map(function (i) { return i.habitId; }), ['x-month25']);
eq('分母只算此刻能打的 3 项', today.total, 3);
eq('周任务周一锁定', today.main.filter(function (i) { return i.habitId === 'x-weekly'; })[0].locked, true);
eq('锁定项给出解锁日 12-09', today.main.filter(function (i) { return i.habitId === 'x-weekly'; })[0].openFrom, '2026-12-09');
eq('已过建议日的年度任务可补做（不锁）', today.main.filter(function (i) { return i.habitId === 'x-year'; })[0].locked, false);
eq('折叠区任务同样锁定', today.folded[0].locked, true);
eq('建议日当天置顶（12-07 无匹配，故按 order）', today.main[0].habitId, 'x-daily');
eq('已过建议日不折叠（账单整理）', today.main.some(function (i) { return i.habitId === 'x-month1'; }), true);
eq('停用任务不出现', today.main.concat(today.folded).some(function (i) { return i.habitId === 'x-off'; }), false);

var wedState = JSON.parse(JSON.stringify(state));
var wedToday = rules.getTodayList(wedState, '2026-12-09');
eq('周三当天「每周复盘」变建议日并置顶', [wedToday.main[0].habitId, wedToday.main[0].isSuggestedToday], ['x-weekly', true]);
eq('周三解锁可打', wedToday.main[0].locked, false);

/* ---------------------------------------------------------------- */
group('6. 冲刺分母（6 每日 + 1 每周，12-07 ~ 12-31 应为 154）');

var spState = seed.createState(at(2026, 12, 7, 10));
spState.habits = [
  { id: 's1', attrId: 'health', title: 'd1', xp: 10, order: 1, enabled: true, recurrence: { type: 'daily' } },
  { id: 's2', attrId: 'health', title: 'd2', xp: 10, order: 2, enabled: true, recurrence: { type: 'daily' } },
  { id: 's3', attrId: 'study',  title: 'd3', xp: 10, order: 3, enabled: true, recurrence: { type: 'daily' } },
  { id: 's4', attrId: 'study',  title: 'd4', xp: 10, order: 4, enabled: true, recurrence: { type: 'daily' } },
  { id: 's5', attrId: 'career', title: 'd5', xp: 10, order: 5, enabled: true, recurrence: { type: 'daily' } },
  { id: 's6', attrId: 'career', title: 'd6', xp: 10, order: 6, enabled: true, recurrence: { type: 'daily' } },
  { id: 's7', attrId: 'create', title: 'w1', xp: 10, order: 7, enabled: true, recurrence: { type: 'weekly', weekdays: [3] } }
];
spState.settings.sprint = { enabled: true, title: 'Q4', startDay: '2026-12-07', endDay: '2026-12-31', habitIds: [] };

var sp = rules.calcSprint(spState, dayKey);
eq('分母 154（6×25 + 1×4）', sp.total, 154);
eq('初始已完成 0', sp.done, 0);
eq('剩余天数 24', sp.daysLeft, 24);
eq('未结束', sp.ended, false);

spState.settings.sprint.habitIds = ['s1', 's7'];
eq('快照只含 1 每日 + 1 每周 → 25+4=29', rules.calcSprint(spState, dayKey).total, 29);

spState.habits.push({ id: 's8', attrId: 'create', title: 'new', xp: 10, order: 8, enabled: true, recurrence: { type: 'daily' } });
eq('新建任务不自动计入快照', rules.calcSprint(spState, dayKey).total, 29);

spState.habits.find(function (h) { return h.id === 's7'; }).enabled = false;
eq('停用任务从分母剔除', rules.calcSprint(spState, dayKey).total, 25);

/* ---------------------------------------------------------------- */
group('7. 打卡 / 撤销 / 升级币 / 防刷');

store.reset(at(2026, 12, 7, 10));
var r1 = store.checkin('h-sport', at(2026, 12, 7, 10));
eq('打卡成功 50 XP', [r1.ok, r1.xp], [true, 50]);
eq('打卡给币 = XP÷10 = 5', r1.coins, 5);
eq('同日重复打卡被拦', store.checkin('h-sport', at(2026, 12, 7, 11)).reason, 'already');

var d2 = store.checkin('h-sport', at(2026, 12, 8, 10));
eq('次日打卡累计 100 XP 触发升级', [d2.xp, d2.levelUps.length], [50, 1]);
eq('升级奖励 Lv1 = 60 币', d2.levelUps[0].coins, 60);

var coinsAfterLevel = store.getDerived(at(2026, 12, 8, 10)).coins;
eq('金币 = 5 + 5 + 60 = 70', coinsAfterLevel, 70);

var lv = store.getDerived(at(2026, 12, 8, 10)).attributes.find(function (a) { return a.id === 'health'; });
eq('健康 Lv1 0/150', [lv.level, lv.xpInLevel, lv.need], [1, 0, 150]);

var un = store.uncheck('h-sport', at(2026, 12, 8, 10));
eq('撤销成功', un.ok, true);
var afterUn = store.getDerived(at(2026, 12, 8, 10));
var healthAfterUn = afterUn.attributes.find(function (a) { return a.id === 'health'; });
eq('撤销后等级回到 Lv0', healthAfterUn.level, 0);
eq('撤销后升级币不回收，金币仍 65', afterUn.coins, 65);

var re = store.checkin('h-sport', at(2026, 12, 8, 10));
eq('重复升级不再发币（防刷）', re.levelUps.length, 0);
eq('金币回到 70', store.getDerived(at(2026, 12, 8, 10)).coins, 70);

eq('前一天不能撤销', store.uncheck('h-sport', at(2026, 12, 9, 10)).reason, 'not-checked');

/* ---------------------------------------------------------------- */
group('8. 连击加成（第 4 天起 ×1.1）');

store.reset(at(2026, 12, 1, 10));
var days = [
  { d: 1, expect: 50 }, { d: 2, expect: 50 }, { d: 3, expect: 50 }, { d: 4, expect: 55 }, { d: 5, expect: 55 }
];
days.forEach(function (t) {
  var res = store.checkin('h-sport', at(2026, 12, t.d, 10));
  eq('第 ' + t.d + ' 天入账 ' + t.expect + ' XP（连击 ' + res.streak + '）', res.xp, t.expect);
});
var bonusTest = rules.applyBonus(30, 1.1);
eq('30 XP ×1.1 向上取整到 5 → 35（不是 30）', bonusTest, 35);
eq('关闭连击加成后无加成', rules.applyBonus(50, rules.bonusFactor(10, false)), 50);

/* ---------------------------------------------------------------- */
group('9. 周期任务幂等（周任务整周只能打一次）+ 未到建议日锁定');

store.reset(at(2026, 12, 7, 10));
var addWeek = store.addHabit({
  title: '每周复盘', attrId: 'health', xp: 50,
  recurrence: { type: 'weekly', weekdays: [3] }
});
eq('新建每周任务', addWeek.ok, true);
var wkLock = store.checkin(addWeek.habit.id, at(2026, 12, 7, 10));
eq('周一（建议日前）不能打', [wkLock.ok, wkLock.reason], [false, 'locked']);
eq('锁定结果带上解锁日', wkLock.openFrom, '2026-12-09');
eq('周二仍锁定', store.checkin(addWeek.habit.id, at(2026, 12, 8, 10)).reason, 'locked');
var wk = store.checkin(addWeek.habit.id, at(2026, 12, 9, 10));
eq('周三建议日可打', wk.ok, true);
eq('周四同周期已打过被拦', store.checkin(addWeek.habit.id, at(2026, 12, 10, 10)).reason, 'already');
eq('下周一又变锁定', store.checkin(addWeek.habit.id, at(2026, 12, 14, 10)).reason, 'locked');
eq('下一周周三可再打', store.checkin(addWeek.habit.id, at(2026, 12, 16, 10)).ok, true);
eq('周期标签正确', rules.recurrenceLabel(addWeek.habit.recurrence), '每周·周三');

// 建议日已过但本周期未做：允许补打（欠账不藏）
var addMon = store.addHabit({
  title: '周一复盘', attrId: 'study', xp: 30,
  recurrence: { type: 'weekly', weekdays: [1] }
});
eq('周三补打本周一任务可打（已过但同周期）',
  store.checkin(addMon.habit.id, at(2026, 12, 9, 10)).ok, true);

// 每月任务：1 号已过可补，25 号还没到要锁
var addM25 = store.addHabit({ title: '体检报告', attrId: 'health', xp: 40, recurrence: { type: 'monthly', monthDay: 25 } });
eq('每月 25 号在 12-07 锁定', store.checkin(addM25.habit.id, at(2026, 12, 7, 10)).reason, 'locked');
eq('每月 25 号在 12-25 可打', store.checkin(addM25.habit.id, at(2026, 12, 25, 10)).ok, true);
var addM1 = store.addHabit({ title: '账单整理', attrId: 'finance', xp: 20, recurrence: { type: 'monthly', monthDay: 1 } });
eq('每月 1 号在 12-17 可补打', store.checkin(addM1.habit.id, at(2026, 12, 17, 10)).ok, true);

/* ---------------------------------------------------------------- */
group('10. 心愿兑换与导出导入');

store.reset(at(2026, 12, 7, 10));
eq('一杯奶茶需 250 币', store.wishCost(store.getState().wishes[0]), 250);
eq('金币不足不能兑换', store.redeem('w-tea', at(2026, 12, 7, 10)).reason, 'not-enough');

var deep = store.getState();
deep.events.push({ id: 'seed-coin', ts: '2026-12-07T00:00:00.000Z', day: '2026-12-07', type: 'levelup', attrId: 'health', level: 99, coins: 300 });
eq('补足金币后可兑换', store.redeem('w-tea', at(2026, 12, 7, 12)).ok, true);
eq('金币扣减 250', store.getDerived(at(2026, 12, 7, 12)).coins, 50);
eq('已兑换不可重复兑换', store.redeem('w-tea', at(2026, 12, 7, 12)).reason, 'redeemed');

var json = store.exportJson(at(2026, 12, 7, 12));
store.reset(at(2026, 12, 7, 12));
eq('导入前任务数 7', store.getState().habits.length, 7);
var imp = store.importJson(json);
eq('导入成功', imp.ok, true);
eq('导入后金币还原为 50', store.getDerived(at(2026, 12, 7, 12)).coins, 50);
eq('导入坏数据被拒', store.importJson('{"data":{}}').reason, 'bad-shape');

/* ---------------------------------------------------------------- */
group('11. 自检与坏存储自愈');

var sc = store.selfCheck(at(2026, 12, 7, 12));
eq('自检通过', sc.ok, true);
eq('自检无问题项', sc.problems, []);

/* ---------------------------------------------------------------- */
group('12. 任务生效区间（区间外不出现、不可打）');

store.reset(at(2026, 12, 7, 10));
var far = store.addHabit({
  title: '寒假背单词', attrId: 'study', xp: 30,
  recurrence: { type: 'daily' }, activeFrom: '2027-01-15', activeTo: '2027-02-20'
});
eq('区间任务新建成功', far.ok, true);
eq('起始日之前不进今日列表',
  store.getToday().main.concat(store.getToday().folded).some(function (i) { return i.habitId === far.habit.id; }), false);
eq('起始日之前打卡被拦', store.checkin(far.habit.id, at(2026, 12, 7, 10)).reason, 'inactive');
eq('起始日前一天仍拦住', store.checkin(far.habit.id, at(2027, 1, 14, 10)).reason, 'inactive');
eq('起始日当天可打', store.checkin(far.habit.id, at(2027, 1, 15, 10)).ok, true);
eq('截止日当天仍可打', store.checkin(far.habit.id, at(2027, 2, 20, 10)).ok, true);
eq('截止日之后被拦', store.checkin(far.habit.id, at(2027, 2, 21, 10)).reason, 'inactive');

var past = store.addHabit({ title: '已结束的活动', attrId: 'social', xp: 10, activeTo: '2026-12-06' });
eq('截止日已过的任务不进列表',
  store.getToday().main.concat(store.getToday().folded).some(function (i) { return i.habitId === past.habit.id; }), false);

eq('区间反了被拒',
  store.addHabit({ title: 'x', xp: 10, attrId: 'health', activeFrom: '2027-03-01', activeTo: '2027-01-01' }).reason, 'bad-range');
eq('编辑成非法区间被拒', store.updateHabit(far.habit.id, { activeTo: '2027-01-01' }).reason, 'bad-range');
eq('清空区间恢复长期有效', store.updateHabit(past.habit.id, { activeTo: null }).ok, true);

store.reset(at(2026, 12, 7, 10));
var c2 = store.addHabit({ title: '限定冲刺', attrId: 'health', xp: 10, recurrence: { type: 'daily' }, activeTo: '2026-12-20' });
store.setSprint({ enabled: true, title: 't', startDay: '2026-12-07', endDay: '2026-12-31', habitIds: [c2.habit.id] });
eq('冲刺分母按生效区间截断为 14 次', store.getSprint().total, 14);

/* ---------------------------------------------------------------- */
group('13. 生效区间最优先（区间内不按建议日锁）');

store.reset(at(2026, 12, 7, 10));

// 对照组：没有区间 → 周一打「每周三」被锁
var plainWeek = store.addHabit({ title: '每周三复盘', attrId: 'study', xp: 30, recurrence: { type: 'weekly', weekdays: [3] } });
eq('无区间的周任务周一仍锁定', store.checkin(plainWeek.habit.id, at(2026, 12, 7, 10)).reason, 'locked');

// 实验组：同样配置但设了区间 → 区间内任意一天可打
var campWeek = store.addHabit({
  title: '冲刺期周三复盘', attrId: 'health', xp: 50,
  recurrence: { type: 'weekly', weekdays: [3] },
  activeFrom: '2026-12-07', activeTo: '2026-12-31'
});
var campItem = store.getToday(at(2026, 12, 7, 10)).main.filter(function (i) { return i.habitId === campWeek.habit.id; })[0];
eq('区间任务周一不锁（byRange）', [campItem.locked, campItem.byRange], [false, true]);
eq('区间任务周一可打（建议日是周三）', store.checkin(campWeek.habit.id, at(2026, 12, 7, 10)).ok, true);
eq('同周再打仍被周期幂等拦住', store.checkin(campWeek.habit.id, at(2026, 12, 9, 10)).reason, 'already');
eq('下一周可再打一次', store.checkin(campWeek.habit.id, at(2026, 12, 14, 10)).ok, true);

// 建议日落在区间外的死锁：每月 25 号，但区间 12-07~12-20
var dead = store.addHabit({
  title: '区间内的月度任务', attrId: 'finance', xp: 20,
  recurrence: { type: 'monthly', monthDay: 25 },
  activeFrom: '2026-12-07', activeTo: '2026-12-20'
});
eq('建议日在区间之后也能打（不死锁）', store.checkin(dead.habit.id, at(2026, 12, 7, 10)).ok, true);
eq('区间结束后仍被拦', store.checkin(dead.habit.id, at(2026, 12, 21, 10)).reason, 'inactive');

eq('checkinWindow 无区间时按建议日锁',
  rules.checkinWindow('2026-12-07', { type: 'weekly', weekdays: [3] }, { recurrence: { type: 'weekly' } }),
  { openFrom: '2026-12-09', locked: true, byRange: false });
eq('checkinWindow 有区间时直接放行',
  rules.checkinWindow('2026-12-07', { type: 'weekly', weekdays: [3] }, { activeFrom: '2026-12-07', activeTo: null }),
  { openFrom: '2026-12-07', locked: false, byRange: true });

/* ---------------------------------------------------------------- */
group('14. 玩家资料（名称 / 头像）');

store.reset(at(2026, 12, 7, 10));
eq('初始名称与空头像', [store.getState().player.name, store.getState().player.avatar], ['张小满', null]);
eq('改名去首尾空格', store.updatePlayer({ name: '  小明  ' }).player.name, '小明');
eq('空名称被拒', store.updatePlayer({ name: '   ' }).reason, 'empty-name');
eq('超长名称截断到 12 字', store.updatePlayer({ name: '一二三四五六七八九十甲乙丙' }).player.name.length, 12);

var tiny = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
eq('dataURL 头像可保存', [store.updatePlayer({ avatar: tiny }).ok, store.getState().player.avatar === tiny], [true, true]);
eq('非 dataURL 头像被拒', store.updatePlayer({ avatar: 'http://a/b.png' }).reason, 'bad-avatar');
eq('超大头条被拒', store.updatePlayer({ avatar: 'data:' + new Array(400002).join('A') }).reason, 'avatar-too-large');
eq('置 null 可清除头像', [store.updatePlayer({ avatar: null }).player.avatar], [null]);

store.updatePlayer({ name: '改名验证', avatar: tiny });
var exported = JSON.parse(store.exportJson(at(2026, 12, 7, 10)));
eq('导出里带玩家资料', [exported.data.player.name, exported.data.player.avatar === tiny], ['改名验证', true]);

/* ---------------------------------------------------------------- */
group('24. 打卡日历（分母与今日列表同口径）');

store.reset(at(2026, 12, 1));
store.checkin('h-sport', at(2026, 12, 1, 9));
store.checkin('h-read', at(2026, 12, 1, 10));
store.checkin('h-sport', at(2026, 12, 3, 9));

var dec = store.getCalendar(2026, 11);
eq('12 月有 31 天', dec.days.length, 31);
eq('2026-12-01 是周二（周一为 1）', dec.firstWeekday, 2);
eq('12-01 完成 2 次', [dec.days[0].done, dec.days[0].total], [2, 7]);
eq('12-02 没有打卡', dec.days[1].done, 0);
eq('12-03 完成 1 次', dec.days[2].done, 1);
eq('12-01 的 XP 已累计', dec.days[0].xp, 90);
eq('本月有打卡的天数', dec.stats.activeDays, 2);
eq('本月完成总数', dec.stats.done, 3);
eq('本月 XP 合计', dec.stats.xp, 140);

// 撤销后日历要跟着回退
store.uncheck('h-read', at(2026, 12, 1, 10));
eq('撤销后 12-01 只剩 1 次', store.getCalendar(2026, 11).days[0].done, 1);

// 跨月：11 月不该看到 12 月的记录
eq('11 月无记录', store.getCalendar(2026, 10).stats.done, 0);
eq('11 月天数', store.getCalendar(2026, 10).days.length, 30);
eq('2026-02 天数', store.getCalendar(2026, 1).days.length, 28);

/* ---------------------------------------------------------------- */
group('25. 打卡记录列表（筛选）');

var allRec = store.getCheckins({});
eq('共 2 条有效打卡', allRec.count, 2);
eq('按天倒序：最新的是 12-03', allRec.rows[0].day, '2026-12-03');
eq('覆盖 2 天', allRec.days, 2);
eq('累计 XP', allRec.xp, 100);   // 12-01 的阅读已被撤销，剩运动 50 + 12-03 运动 50
eq('记录里带任务名与属性名', [allRec.rows[0].habitTitle, allRec.rows[0].attrName], ['运动 30 分钟', '健康']);

eq('按属性筛选（健康）', store.getCheckins({ attrId: 'health' }).count, 2);
eq('按属性筛选（学习）', store.getCheckins({ attrId: 'study' }).count, 0);
eq('按分类筛选（运动）', store.getCheckins({ categoryId: 'c-sport' }).count, 2);
eq('按任务筛选', store.getCheckins({ habitId: 'h-read' }).count, 0);
eq('按日期区间筛选（只 12-03）', store.getCheckins({ from: '2026-12-03', to: '2026-12-03' }).count, 1);
eq('区间外没有记录', store.getCheckins({ from: '2026-11-01', to: '2026-11-30' }).count, 0);

// 撤销过的不算「完成」
store.checkin('h-read', at(2026, 12, 4, 9));
eq('新打卡后共 3 条', store.getCheckins({}).count, 3);
store.uncheck('h-read', at(2026, 12, 4, 9));
eq('撤销后回到 2 条', store.getCheckins({}).count, 2);

/* ---------------------------------------------------------------- */
group('26. 页面文案（左上角标题 / 副标题）');

var b0 = store.getBranding();
eq('出厂标题', b0.title, '人生 RPG · 打卡练级器');
eq('出厂副标题', b0.subtitle, '把日子过成练级 · 打卡记录跟着账号走');

var b1 = store.updateBranding({ title: '小满的练级本', subtitle: '今天也要涨经验' });
eq('改标题生效', [b1.ok, store.getBranding().title], [true, '小满的练级本']);
eq('改副标题生效', store.getBranding().subtitle, '今天也要涨经验');
eq('标题不能为空', store.updateBranding({ title: '   ' }).reason, 'empty-title');
eq('副标题允许为空', store.updateBranding({ subtitle: '' }).ok, true);
eq('空副标题读出来是空', store.getBranding().subtitle, '');
eq('标题超长被截断', store.updateBranding({ title: new Array(40).join('长') }).branding.title.length, 24);

store.resetBranding();
eq('恢复默认标题', store.getBranding().title, '人生 RPG · 打卡练级器');
eq('改文案会打配置时间戳（会同步到别的设备）', store.getState().configUpdatedAt > 0, true);

/* ---------------------------------------------------------------- */

console.log('\n────────────────────────────');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) {
  console.log('\n失败明细：');
  failures.forEach(function (f) { console.log('  · ' + f); });
  process.exit(1);
}
