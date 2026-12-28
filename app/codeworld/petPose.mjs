// 宠物状态 -> 姿势（纯函数，界面和测试都用它）。
// fx 是「刚刚做了什么」带来的短期反馈（几秒后回到常态姿势），不来自服务端，也不改存档。

export const PET_FX_MS = 2600;

export function fxAfterAction(action) {
  if (action === "feed" || action === "snack") return "eat";
  if (action === "play") return "happy";
  if (action === "train") return "train";
  if (action === "sleep") return "sleep";
  if (action === "wake") return "idle";
  if (action === "evolve") return "evolve";
  return "idle";
}

/** 常态姿势只看服务端返回的饱食度/心情/体力与是否睡着，不做本地猜测。 */
export function idlePoseForSave(save) {
  if (!save) return "idle";
  if (!save.hatched) return "egg";
  if (save.state === "sleeping") return "sleep";
  if (save.mood < 35 || save.hunger < 25) return "sad";
  if (save.mood >= 75 && save.hunger >= 60 && save.energy >= 40) return "happy";
  return "idle";
}

export function poseForSave(save, fx) {
  return fx && fx !== "idle" ? fx : idlePoseForSave(save);
}

/** 属性条的中文描述（只描述，不做规则判断——规则在服务端）。 */
export function statHint(value) {
  if (value >= 75) return "充足";
  if (value >= 40) return "一般";
  if (value >= 20) return "偏低";
  return "很低";
}
