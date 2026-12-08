/* 人生 RPG · 初始数据
 * 六大属性 + 分类 + 7 个示例任务（与截图一致，总计 280 XP/天）
 */
(function (root) {
  'use strict';

  // 左上角文案的出厂值；用户改了之后存在 settings.branding 里
  var BRANDING = {
    title: '人生 RPG · 打卡练级器',
    subtitle: '把日子过成练级 · 打卡记录跟着账号走'
  };

  function createState(now) {
    var day = now ? now : new Date();
    var stamp = day.getFullYear() + '-' + pad(day.getMonth() + 1) + '-' + pad(day.getDate());

    var attributes = [
      { id: 'health',  name: '健康', icon: '💪', color: '#22c55e', tag: '身体是本金' },
      { id: 'study',   name: '学习', icon: '📚', color: '#38bdf8', tag: '输入' },
      { id: 'finance', name: '财务', icon: '💰', color: '#fbbf24', tag: '守住钱' },
      { id: 'social',  name: '社交', icon: '🤝', color: '#f472b6', tag: '连接' },
      { id: 'career',  name: '事业', icon: '🚀', color: '#a78bfa', tag: '推进' },
      { id: 'create',  name: '创作', icon: '✍️', color: '#fb923c', tag: '输出' }
    ];

    var categories = [
      { id: 'c-sport',   attrId: 'health',  name: '运动' },
      { id: 'c-sleep',   attrId: 'health',  name: '作息' },
      { id: 'c-read',    attrId: 'study',   name: '阅读' },
      { id: 'c-account', attrId: 'finance', name: '记账' },
      { id: 'c-contact', attrId: 'social',  name: '联络' },
      { id: 'c-exec',    attrId: 'career',  name: '执行' },
      { id: 'c-write',   attrId: 'create',  name: '写作' }
    ];

    function daily() { return { type: 'daily', weekdays: [], monthDay: null, yearMonth: null, yearDay: null }; }

    var habits = [
      { id: 'h-sport',   attrId: 'health',  categoryId: 'c-sport',   title: '运动 30 分钟',   xp: 50, order: 1, enabled: true, icon: '💪', createdAt: stamp, recurrence: daily() },
      { id: 'h-sleep',   attrId: 'health',  categoryId: 'c-sleep',   title: '23:30 前睡觉',   xp: 30, order: 2, enabled: true, icon: '😴', createdAt: stamp, recurrence: daily() },
      { id: 'h-read',    attrId: 'study',   categoryId: 'c-read',    title: '阅读 20 分钟',   xp: 40, order: 3, enabled: true, icon: '📖', createdAt: stamp, recurrence: daily() },
      { id: 'h-account', attrId: 'finance', categoryId: 'c-account', title: '记一笔账',       xp: 20, order: 4, enabled: true, icon: '🧾', createdAt: stamp, recurrence: daily() },
      { id: 'h-friend',  attrId: 'social',  categoryId: 'c-contact', title: '联系一位朋友',   xp: 30, order: 5, enabled: true, icon: '💬', createdAt: stamp, recurrence: daily() },
      { id: 'h-3things', attrId: 'career',  categoryId: 'c-exec',    title: '完成 3 件要事',  xp: 60, order: 6, enabled: true, icon: '🎯', createdAt: stamp, recurrence: daily() },
      { id: 'h-write',   attrId: 'create',  categoryId: 'c-write',   title: '写作 30 分钟',   xp: 50, order: 7, enabled: true, icon: '✍️', createdAt: stamp, recurrence: daily() }
    ];

    var wishes = [
      { id: 'w-tea',   title: '一杯奶茶',   priceYuan: 25, icon: '🧋', createdAt: stamp, redeemedAt: null },
      { id: 'w-movie', title: '看一场电影', priceYuan: 60, icon: '🎬', createdAt: stamp, redeemedAt: null }
    ];

    return {
      version: 2,
      // 出厂数据视为「从未配置」= 0：新设备首次同步时，云端的真实配置一定比它新，
      // 不会被本机的默认示例任务反过来覆盖（改任何配置都会由 saveConfig 打上真实时间）
      configUpdatedAt: 0,
      player: { name: '张小满', avatar: null, createdAt: stamp },
      settings: {
        streakBonus: true,
        coinPerCheckin: 0.1,
        ui: { foldOthersExpanded: false },
        branding: { title: BRANDING.title, subtitle: BRANDING.subtitle },
        sprint: { enabled: false, title: '', startDay: null, endDay: null, habitIds: [] }
      },
      attributes: attributes,
      categories: categories,
      habits: habits,
      wishes: wishes,
      events: []
    };
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  root.RPG = root.RPG || {};
  root.RPG.seed = { createState: createState, BRANDING: BRANDING };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RPG.seed;
})(typeof globalThis !== 'undefined' ? globalThis : this);
