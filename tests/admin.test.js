/* 人生 RPG · 后台管理相关数据层测试（零依赖，node tests/admin.test.js）
 * 覆盖：新建任务（含图标/循环）、编辑任务、两级分类增改删、属性编辑校验
 */
'use strict';

var path = require('path');
require(path.join(__dirname, '..', 'assets', 'rules.js'));
require(path.join(__dirname, '..', 'assets', 'seed.js'));
var store = require(path.join(__dirname, '..', 'assets', 'store.js'));

var rules = globalThis.RPG.rules;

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
function at(y, m, d, h) { return new Date(y, m - 1, d, h || 10, 0, 0); }

/* ---------------------------------------------------------------- */
group('1. 新建任务');

store.reset(at(2026, 12, 7));

var r1 = store.addHabit({ title: '每周复盘', xp: 80, attrId: 'career', recurrence: { type: 'weekly', weekdays: [3] } });
eq('新建成功', r1.ok, true);
eq('默认图标兜底', r1.habit.icon, '📌');
eq('order 排到末尾', r1.habit.order, 8);
eq('循环类型保留', r1.habit.recurrence.type, 'weekly');
eq('周几保留', r1.habit.recurrence.weekdays, [3]);

var r2 = store.addHabit({ title: '每月体检报告', xp: 40, attrId: 'health', icon: '🩺', recurrence: { type: 'monthly', monthDay: 25 } });
eq('每月任务新建成功', r2.ok, true);
eq('图标写入', r2.habit.icon, '🩺');
eq('几号写入', r2.habit.recurrence.monthDay, 25);

eq('空标题被拒', store.addHabit({ title: '   ', xp: 10, attrId: 'health' }).reason, 'empty-title');
eq('坏 XP 被拒', store.addHabit({ title: 'x', xp: 0, attrId: 'health' }).reason, 'bad-xp');
eq('坏属性被拒', store.addHabit({ title: 'x', xp: 10, attrId: 'nope' }).reason, 'bad-attr');
eq('周几越界被清洗', store.addHabit({ title: 'y', xp: 10, attrId: 'health', recurrence: { type: 'weekly', weekdays: [0, 3, 8, 3] } }).habit.recurrence.weekdays, [3]);
eq('每月 99 号被夹到 1', store.addHabit({ title: 'z', xp: 10, attrId: 'health', recurrence: { type: 'monthly', monthDay: 99 } }).habit.recurrence.monthDay, 1);

/* ---------------------------------------------------------------- */
group('2. 编辑任务');

var target = r1.habit.id;
eq('改标题', store.updateHabit(target, { title: '每周复盘 15 分钟' }).habit.title, '每周复盘 15 分钟');
eq('改 XP', store.updateHabit(target, { xp: 90 }).habit.xp, 90);
eq('改图标', store.updateHabit(target, { icon: '🔁' }).habit.icon, '🔁');
eq('空图标不覆盖原值', store.updateHabit(target, { icon: '  ' }).habit.icon, '🔁');
eq('空标题被拒', store.updateHabit(target, { title: '' }).reason, 'empty-title');
eq('坏 XP 被拒', store.updateHabit(target, { xp: -5 }).reason, 'bad-xp');
eq('改成每天', store.updateHabit(target, { recurrence: { type: 'daily' } }).habit.recurrence.type, 'daily');

/* ---------------------------------------------------------------- */
group('3. 二级分类');

var c = store.addCategory('health', '拉伸');
eq('新增分类成功', c.ok, true);
eq('同名分类被拒', store.addCategory('health', '拉伸').reason, 'duplicate');
eq('换个属性可同名', store.addCategory('study', '拉伸').ok, true);
eq('空名被拒', store.addCategory('health', '  ').reason, 'empty-name');
eq('坏属性被拒', store.addCategory('nope', '甲').reason, 'bad-attr');

eq('改名成功', store.updateCategory(c.category.id, { name: '拉伸放松' }).category.name, '拉伸放松');
eq('改名后分类数不变', store.categoriesOf('health').filter(function (x) { return x.name === '拉伸放松'; }).length, 1);

var bound = store.addHabit({ title: '睡前拉伸', xp: 20, attrId: 'health', categoryId: c.category.id });
eq('任务挂到分类', bound.habit.categoryId, c.category.id);
store.removeCategory(c.category.id);
eq('删分类后任务变未分类', store.getState().habits.filter(function (h) { return h.id === bound.habit.id; })[0].categoryId, null);
eq('删分类不删任务', !!store.getState().habits.filter(function (h) { return h.id === bound.habit.id; })[0], true);

/* ---------------------------------------------------------------- */
group('4. 属性编辑');

eq('改名', store.updateAttribute('health', { name: '体质' }).attribute.name, '体质');
eq('改图标', store.updateAttribute('health', { icon: '🫀' }).attribute.icon, '🫀');
eq('改标签', store.updateAttribute('health', { tag: '本金' }).attribute.tag, '本金');
eq('改颜色', store.updateAttribute('health', { color: '#22C55E' }).attribute.color, '#22c55e');
eq('坏颜色被拒', store.updateAttribute('health', { color: 'green' }).reason, 'bad-color');
eq('空名被拒', store.updateAttribute('health', { name: '' }).reason, 'empty-name');
eq('坏属性 id 被拒', store.updateAttribute('nope', { name: 'x' }).reason, 'no-attr');
eq('改名不影响历史归属', rules.attrTotalXp(store.getState(), 'health'), 0);
eq('新增属性', store.addAttribute({ name: '情绪', icon: '🌤', color: '#60a5fa' }).ok, true);
eq('属性数变 7', store.getState().attributes.length, 7);

/* ---------------------------------------------------------------- */
group('5. 排序与删除保护');

var before = store.getState().habits.slice().sort(function (a, b) { return a.order - b.order; }).map(function (h) { return h.id; });
store.moveHabit(before[1], -1);
var after = store.getState().habits.slice().sort(function (a, b) { return a.order - b.order; }).map(function (h) { return h.id; });
eq('上移成功', after[0], before[1]);
eq('首项再上移无效', store.moveHabit(after[0], -1).reason, 'edge');

store.checkin(bound.habit.id, at(2026, 12, 7, 12));
eq('打卡后健康累计 XP = 20', rules.attrTotalXp(store.getState(), 'health'), 20);
eq('有历史的任务不能删', store.removeHabit(bound.habit.id).reason, 'has-history');
eq('无历史的任务能删', store.removeHabit(r2.habit.id).ok, true);

/* ---------------------------------------------------------------- */
group('6. 后台改动立刻影响今日列表');

var today = store.getToday(at(2026, 12, 7, 12));
ok('新建的每月 25 号任务在列表里', today.main.concat(today.folded).some(function (i) { return i.habit.id === r1.habit.id; }));

store.setHabitEnabled(r1.habit.id, false);
var today2 = store.getToday(at(2026, 12, 7, 12));
eq('停用后从列表消失', today2.main.concat(today2.folded).some(function (i) { return i.habit.id === r1.habit.id; }), false);

/* ---------------------------------------------------------------- */
console.log('\n────────────────────────────');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (fail) {
  console.log('\n失败明细：');
  failures.forEach(function (f) { console.log('  · ' + f); });
  process.exit(1);
}
