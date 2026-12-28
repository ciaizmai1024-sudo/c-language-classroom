// CodeWorld 游戏规则（纯数据 + 纯函数，不碰数据库、不碰网络）。
// 服务端是唯一算账的人：客户端只能请求动作，状态与奖励都由 server/codeworld.mjs 落地。
// 刻意不做：离线衰减、死亡、抽奖、定时任务（见 docs/codeworld-backend.md §7）。

export const STAT_MIN = 0;
export const STAT_MAX = 100;
export const MAX_LEVEL = 20;
export const MAX_STAGE = 3;
export const SKIN_UNLOCK_LEVEL = 5;
export const TASK_CARE_SUPPLY = Object.freeze({ energy: 8, food: 1 });
export const NAME_MIN = 1;
export const NAME_MAX = 12;

/** 三种宠物：基础属性、成长系数、阶段名称都明显不同。 */
export const SPECIES = Object.freeze({
  huoli: Object.freeze({
    id: 'huoli',
    name: '火狸',
    element: '火',
    tagline: '性子急，心情来得快也掉得快，训练涨经验最多。',
    base: Object.freeze({ hunger: 55, mood: 70, energy: 45 }),
    factor: Object.freeze({ xp: 1.4, drain: 1.25, moodSwing: 1.3 }),
    stages: Object.freeze(['火种', '火苗兽', '焰尾兽']),
    // 达到该等级 + 付该金币才能进入下一阶段（下标 0 是领取时即阶段 1）。
    evolve: Object.freeze([
      Object.freeze({ level: 1, coins: 0 }),
      Object.freeze({ level: 4, coins: 60 }),
      Object.freeze({ level: 8, coins: 150 }),
    ]),
    starter: Object.freeze({ coins: 30, items: { food: 4, snack: 1 } }),
  }),
  tanko: Object.freeze({
    id: 'tanko',
    name: '苔球',
    element: '草',
    tagline: '耐饿耐练，情绪稳，但经验涨得慢。',
    base: Object.freeze({ hunger: 75, mood: 50, energy: 70 }),
    factor: Object.freeze({ xp: 0.8, drain: 0.7, moodSwing: 0.8 }),
    stages: Object.freeze(['苔种', '苔球兽', '苔林兽']),
    evolve: Object.freeze([
      Object.freeze({ level: 1, coins: 0 }),
      Object.freeze({ level: 4, coins: 50 }),
      Object.freeze({ level: 8, coins: 120 }),
    ]),
    starter: Object.freeze({ coins: 35, items: { food: 5, snack: 1 } }),
  }),
  leki: Object.freeze({
    id: 'leki',
    name: '雷叽',
    element: '电',
    tagline: '体力最足、最爱训练，可是不太耐饿。',
    base: Object.freeze({ hunger: 40, mood: 60, energy: 85 }),
    factor: Object.freeze({ xp: 1.15, drain: 1.0, moodSwing: 1.0 }),
    stages: Object.freeze(['电泡', '静电叽', '雷翎叽']),
    evolve: Object.freeze([
      Object.freeze({ level: 1, coins: 0 }),
      Object.freeze({ level: 5, coins: 70 }),
      Object.freeze({ level: 9, coins: 160 }),
    ]),
    starter: Object.freeze({ coins: 32, items: { food: 3, snack: 2 } }),
  }),
});

/** 商店目录（MVP：口粮 + 三件玩具/道具 + 三档房屋）。 */
export const ITEMS = Object.freeze({
  food: Object.freeze({ id: 'food', name: '口粮', price: 6, kind: 'food', note: '喂食要吃的东西。' }),
  snack: Object.freeze({ id: 'snack', name: '零食', price: 12, kind: 'snack', note: '直接加心情，耐饿效果小。' }),
  ball: Object.freeze({ id: 'ball', name: '小皮球', price: 30, kind: 'toy', note: '玩耍时消耗，玩得更开心。' }),
  whistle: Object.freeze({ id: 'whistle', name: '训练哨', price: 40, kind: 'tool', note: '训练时消耗，经验更多。' }),
  blanket: Object.freeze({ id: 'blanket', name: '暖毯', price: 25, kind: 'tool', note: '睡觉时消耗，恢复更快。' }),
});

export const HOUSES = Object.freeze({
  nest: Object.freeze({ id: 'nest', name: '纸盒窝', price: 0, rewardRate: 1.0, note: '默认住处。' }),
  cabin: Object.freeze({ id: 'cabin', name: '小木屋', price: 120, rewardRate: 1.15, note: '任务、分层练习与排位金币 +15%。' }),
  treehouse: Object.freeze({ id: 'treehouse', name: '大树屋', price: 300, rewardRate: 1.3, note: '任务、分层练习与排位金币 +30%。' }),
});

/** 分层练习答对奖励：按题目层级（1 基础巩固 / 2 进阶练习 / 3 综合应用）增加金币、体力与经验。 */
export const PRACTICE_REWARDS = Object.freeze({
  1: Object.freeze({ level: 1, label: '基础巩固', coins: 4, energy: 4, xp: 6 }),
  2: Object.freeze({ level: 2, label: '进阶练习', coins: 6, energy: 6, xp: 8 }),
  3: Object.freeze({ level: 3, label: '综合应用', coins: 8, energy: 8, xp: 10 }),
});

export function practiceRewardForLevel(level) {
  const lv = Math.max(1, Math.min(3, Math.trunc(Number(level) || 1)));
  return PRACTICE_REWARDS[lv];
}

/** 排位赛与晋级赛胜出奖励：金币受房屋倍率加成，体力受 0~100 上限约束。 */
export const ARENA_WIN_REWARD = Object.freeze({ coins: 12, energy: 15, xp: 12 });
export const PROMOTION_WIN_REWARD = Object.freeze({ coins: 20, energy: 25, xp: 20 });

/** 宠物动作（服务端状态变化）；解释器里的同名动作只是判题事件，不改状态。 */
export const PET_ACTIONS = Object.freeze({
  feed: Object.freeze({
    name: '喂食',
    item: 'food',
    effects: Object.freeze({ hunger: 20, mood: 3, energy: 2 }),
    xp: 0,
    needs: Object.freeze({}),
  }),
  snack: Object.freeze({
    name: '加零食',
    item: 'snack',
    effects: Object.freeze({ hunger: 8, mood: 12, energy: 3 }),
    xp: 0,
    needs: Object.freeze({}),
  }),
  play: Object.freeze({
    name: '玩耍',
    item: null,
    effects: Object.freeze({ hunger: -6, mood: 16, energy: -12 }),
    xp: 3,
    needs: Object.freeze({ energy: 12 }),
  }),
  train: Object.freeze({
    name: '训练',
    item: null,
    effects: Object.freeze({ hunger: -12, mood: -5, energy: -20 }),
    xp: 14,
    needs: Object.freeze({ energy: 20, hunger: 20 }),
  }),
  sleep: Object.freeze({
    name: '睡觉',
    item: null,
    effects: Object.freeze({ hunger: -4, mood: -2, energy: 18 }),
    xp: 0,
    needs: Object.freeze({}),
    sleepToggle: true,
  }),
  wake: Object.freeze({
    name: '唤醒',
    item: null,
    effects: Object.freeze({ hunger: 0, mood: 1, energy: 0 }),
    xp: 0,
    needs: Object.freeze({}),
    sleepToggle: true,
  }),
});

/** 玩耍/训练时若背包里有对应道具，会额外加成并消耗一个。 */
export const ITEM_BONUS = Object.freeze({
  play: Object.freeze({ item: 'ball', effects: Object.freeze({ mood: 8, energy: -4 }), xp: 4 }),
  train: Object.freeze({ item: 'whistle', effects: Object.freeze({ mood: -2, energy: -4 }), xp: 8 }),
  sleep: Object.freeze({ item: 'blanket', effects: Object.freeze({ energy: 15, mood: 3 }), xp: 0 }),
});

export const clampStat = (n) => Math.max(STAT_MIN, Math.min(STAT_MAX, Math.trunc(n)));

/** 升到 level+1 所需累计 XP（等差），levelForXp 用它反推等级。 */
export function xpForLevel(level) {
  let need = 0;
  for (let l = 1; l < level; l++) need += 60 + (l - 1) * 25;
  return need;
}
export function levelForXp(xp) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}
export function xpToNext(xp) {
  const level = levelForXp(xp);
  if (level >= MAX_LEVEL) return null;
  return xpForLevel(level + 1) - xp;
}

/** 任务金币按房屋加成放大（练习奖励同样适用）。 */
export function rewardCoins(base, house) {
  const rate = HOUSES[house]?.rewardRate ?? 1;
  return Math.round(base * rate);
}

/** 某阶段的解锁条件（给界面/教师看，不代表玩家已进化）。 */
export function stageRequirement(speciesId, stage) {
  const need = SPECIES[speciesId]?.evolve?.[stage - 1];
  return need ? { level: need.level, coins: need.coins } : null;
}

/** 把一份基础状态套上宠物系数，得到本次动作的增量（正数=恢复，负数=消耗）。 */
export function actionDelta(speciesId, action, inventory = {}) {
  const species = SPECIES[speciesId];
  const rule = PET_ACTIONS[action];
  if (!species || !rule) return null;
  const delta = { hunger: rule.effects.hunger, mood: rule.effects.mood, energy: rule.effects.energy };
  let xp = rule.xp;
  const bonus = ITEM_BONUS[action];
  let usedItem = null;
  if (bonus && (inventory[bonus.item] | 0) > 0) {
    usedItem = bonus.item;
    delta.hunger += bonus.effects.hunger;
    delta.mood += bonus.effects.mood * species.factor.moodSwing;
    delta.energy += bonus.effects.energy;
    xp += bonus.xp;
  }
  if (action === 'train') {
    xp = Math.round(xp * species.factor.xp);
    delta.energy *= species.factor.drain;
    delta.hunger *= species.factor.drain;
  }
  if (action === 'play') {
    xp = Math.round(xp * species.factor.xp);
    delta.mood *= species.factor.moodSwing;
    delta.energy *= species.factor.drain;
  }
  return { delta, xp, usedItem, rule };
}

/** 动作能不能做（不满足条件时给出中文原因）。 */
export function actionBlocked(save, action, inventory = {}) {
  const rule = PET_ACTIONS[action];
  if (!rule) return '没有这个动作。';
  const state = save.state === 'sleeping' ? 'sleeping' : 'awake';
  if (state === 'sleeping' && action !== 'wake')
    return `${SPECIES[save.species].stages[save.stage - 1]}正在睡觉，请先唤醒它。`;
  if (state === 'awake' && action === 'wake') return '它没有睡着。';
  for (const [stat, min] of Object.entries(rule.needs))
    if ((save[stat] ?? 0) < min)
      return `${STAT_LABEL[stat]}不足（需要 ${min}，现在 ${save[stat] ?? 0}），先照顾它再去。`;
  if (rule.item && (inventory[rule.item] | 0) <= 0)
    return `背包里没有${ITEMS[rule.item].name}，先去商店买。`;
  return null;
}

export const STAT_LABEL = Object.freeze({ hunger: '饱食度', mood: '心情', energy: '体力' });

export const DEFAULT_STATE = 'awake';
