// CodeWorld 界面入口（这一段只做界面，不改服务端）。
// 只在用户点击 CodeWorld 页签时由 app/page.tsx 动态 import 进来，首屏不会下载这个模块。
// 所有状态、金币、道具、进化、奖励都只认 /api/codeworld/* 的返回值；界面不自己算账。
import { useCallback, useEffect, useRef, useState } from "react";
import "./codeworld.css";
import { codeworldApi, type CwConfig, type CwSave, type CwTask, type LearningView } from "./api";
import { PetCanvas, type PetPose } from "./PetCanvas";
import { PET_FX_MS, fxAfterAction, poseForSave, statHint } from "./petPose.mjs";
import { TaskBoard } from "./TaskBoard";
import { TeacherBoard } from "./TeacherBoard";
import { SkinEditor } from "./SkinEditor";

interface CodeWorldAppProps {
  user: { id: string; name: string; role: string };
  onPractice?: (topic: string) => void;
  onArena?: () => void;
}

type Panel = "pet" | "tasks" | "shop" | "teacher";

export function CodeWorldApp({ user, onPractice, onArena }: CodeWorldAppProps) {
  const [config, setConfig] = useState<CwConfig | null>(null);
  const [save, setSave] = useState<CwSave | null>(null);
  const [skinRecord, setSkinRecord] = useState<{ revision: number | null; png: string | null } | null>(null);
  const [tasks, setTasks] = useState<CwTask[]>([]);
  const [initialTaskId, setInitialTaskId] = useState<string | undefined>(undefined);
  const [panel, setPanel] = useState<Panel>(user.role === "teacher" ? "teacher" : "pet");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [fx, setFx] = useState<PetPose | null>(null);
  const [mode, setMode] = useState<"fps30" | "static">("fps30");
  const [paused, setPaused] = useState(false);
  const [name, setName] = useState("");
  const fxTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const c = await codeworldApi.config();
      setConfig(c);
      if (c.role === "student" && c.enabled) {
        const s = await codeworldApi.save();
        setSave(s.save);
        if (s.save) setTasks((await codeworldApi.tasks()).tasks);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(initialLoad);
      if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
    };
  }, [load]);

  function showFx(action: string) {
    const pose = fxAfterAction(action) as PetPose;
    setFx(pose);
    if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
    fxTimer.current = window.setTimeout(() => setFx(null), PET_FX_MS);
  }

  async function call<T>(fn: () => Promise<T>, then?: (v: T) => void) {
    setError("");
    setBusy(true);
    try {
      const v = await fn();
      then?.(v);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const skinRev = save?.skin?.unlocked ? save.skin.updated : null;
  const privateSkin = skinRev !== null && skinRecord?.revision === skinRev ? skinRecord.png : null;
  useEffect(() => {
    if (skinRev === null || skinRecord?.revision === skinRev) return;
    let active = true;
    void codeworldApi.skin().then(v => {
      if (active) setSkinRecord({ revision: skinRev, png: v.png });
    }).catch(e => { if (active) setError((e as Error).message); });
    return () => { active = false; };
  }, [skinRev, skinRecord?.revision]);

  async function changeSkin(png: string | null) {
    setError("");
    setBusy(true);
    try {
      const v = png ? await codeworldApi.uploadSkin(png) : await codeworldApi.removeSkin();
      setSave(v.save);
      setSkinRecord({ revision: v.save.skin?.updated ?? null, png: v.png });
      setNotice(png ? "自定义皮肤已保存，不影响养成进度。" : "已恢复原版外观，养成进度保留。");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally { setBusy(false); }
  }

  if (config === null)
    return (
      <section className="cw-panel">
        <p className="muted">{busy ? "正在读取 CodeWorld 配置…" : error || "准备中…"}</p>
        {error && (
          <button type="button" className="cw-btn" onClick={() => void load()}>
            重试
          </button>
        )}
      </section>
    );

  const isTeacher = user.role === "teacher";
  const pose: PetPose = fx ?? poseForSave(save, null);

  return (
    <section className="cw-panel">
      <header className="cw-head">
        <div>
          <p className="eyebrow">CODEWORLD · {config.language}</p>
          <h2>写程序照顾一只宠物</h2>
          <p className="muted">
            任务版本 {config.taskRev} · 共 {config.taskCount} 课
            {config.classroomMode ? ` · 课堂模式开放到第 ${config.maxOrder} 课` : " · 课堂模式关闭"}
            {isTeacher ? " · 教师账号（不养宠物）" : ""}
          </p>
        </div>
        <div className="cw-nav" role="tablist" aria-label="CodeWorld 分区">
          {!isTeacher && (
            <>
              <button
                type="button"
                role="tab"
                aria-selected={panel === "pet"}
                className={panel === "pet" ? "cw-btn cw-btn-on" : "cw-btn"}
                onClick={() => setPanel("pet")}
              >
                萌宠
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panel === "tasks"}
                className={panel === "tasks" ? "cw-btn cw-btn-on" : "cw-btn"}
                onClick={() => {
                  setPanel("tasks");
                  if (tasks.length === 0)
                    void call(() => codeworldApi.tasks(), (v) => setTasks(v.tasks));
                }}
              >
                任务
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panel === "shop"}
                className={panel === "shop" ? "cw-btn cw-btn-on" : "cw-btn"}
                onClick={() => setPanel("shop")}
              >
                商店
              </button>
            </>
          )}
          {isTeacher && (
            <button
              type="button"
              role="tab"
              aria-selected={panel === "teacher"}
              className={panel === "teacher" ? "cw-btn cw-btn-on" : "cw-btn"}
              onClick={() => setPanel("teacher")}
            >
              班级设置与统计
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="error banner" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <output className="notice banner">{notice}</output>
      )}

      {!config.enabled && (
        <p className="cw-warn">
          这个班级还没有开放 CodeWorld{isTeacher ? "（可在“班级设置与统计”里逐班打开）" : "，请联系教师开通。"}
        </p>
      )}

      {isTeacher && panel === "teacher" && (
        <TeacherBoard config={config} onError={setError} onNotice={setNotice} />
      )}

      {!isTeacher && panel === "pet" && (
        <PetRoom
          config={config}
          save={save}
          skin={privateSkin}
          onSkinChange={changeSkin}
          onShop={() => setPanel("shop")}
          pose={pose}
          mode={mode}
          paused={paused}
          busy={busy}
          onMode={(m) => setMode(m)}
          onPause={() => setPaused((p) => !p)}
          name={name}
          setName={setName}
          onEgg={(speciesId) =>
            void call(
              () => codeworldApi.egg(speciesId),
              (v) => {
                setSave(v.save);
                setNotice(`领到了${v.save.speciesName}的蛋，给它起个名字吧。`);
              },
            )
          }
          onHatch={() =>
            void call(
              () => codeworldApi.hatch(name),
              (v) => {
                setSave(v.save);
                setName("");
                setNotice(
                  `${v.save.petName} 出壳了，新手包已入账（金币与道具由服务端发放）。`,
                );
              },
            )
          }
          onAct={(action) =>
            void call(
              () => codeworldApi.act(action),
              (v) => {
                setSave(v.save);
                showFx(action);
                setNotice(
                  `${config.actions.find(a => a.id === action)?.name ?? action}：饱食度 ${v.save.hunger}、心情 ${v.save.mood}、体力 ${v.save.energy}` +
                    `${v.xpGained ? ` · +${v.xpGained} 经验` : ""}`,
                );
              },
            )
          }
          onEvolve={() =>
            void call(
              () => codeworldApi.evolve(),
              (v) => {
                setSave(v.save);
                showFx("evolve");
                setNotice(`进化成 ${v.save.stageName} 了。`);
              },
            )
          }
          onLearningPath={(path) => void call(() => codeworldApi.learningPath(path), v => {
            setSave(v.save);
            setNotice("成长方向已保存，已有技能和金币都保留。");
          })}
          onLearningTask={(taskId) => {
            setInitialTaskId(taskId);
            if (tasks.length) setPanel("tasks");
            else void call(() => codeworldApi.tasks(), v => { setTasks(v.tasks); setPanel("tasks"); });
          }}
          onPractice={onPractice}
          onArena={onArena}
          onDemo={(pose) => {
            setFx(pose as PetPose);
            if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
            fxTimer.current = window.setTimeout(() => setFx(null), PET_FX_MS);
          }}
          onRefresh={() =>
            void call(
              () => codeworldApi.save(),
              (v) => {
                setSave(v.save);
                if (v.save)
                  setNotice(
                    `已刷新：体力 ${v.save.energy} · 金币 ${v.save.coins} · 等级 ${v.save.level}`,
                  );
              },
            )
          }
        />
      )}

      {!isTeacher && panel === "tasks" && (
        <>
          {!save && config.enabled && <p className="cw-warn">先去「萌宠」领蛋并起名，才能提交任务。</p>}
          {save && (
            <TaskBoard
              tasks={tasks}
              initialTaskId={initialTaskId}
              skin={privateSkin}
              save={save}
              limits={config.limits}
              onSaved={(s) => {
                const before = new Set(save.learning?.skills.filter(k => k.unlocked).map(k => k.id) ?? []);
                const newly = s.learning?.skills.filter(k => k.unlocked && !before.has(k.id)) ?? [];
                setSave(s);
                if (newly.length) {
                  setNotice(`新技能解锁：${newly.map(k => k.name).join("、")}！回到萌宠页试试技能演示。`);
                  showFx("evolve");
                }
              }}
              onTasks={(t) => setTasks(t)}
              onError={setError}
            />
          )}
        </>
      )}

      {!isTeacher && panel === "shop" && (
        <ShopBoard
          config={config}
          save={save}
          busy={busy}
          onBuy={(item, qty) =>
            void call(
              () => codeworldApi.buy(item, qty),
              (v) => {
                setSave(v.save);
                setNotice(`买了 ${qty} 个${item}，金币 ${v.save.coins}。`);
              },
            )
          }
          onHouse={(house) =>
            void call(
              () => codeworldApi.buyHouse(house),
              (v) => {
                setSave(v.save);
                setNotice(`换成${v.save.houseName}，之后任务金币按 ${v.save.house} 计算。`);
              },
            )
          }
        />
      )}
    </section>
  );
}

function PetRoom({
  config,
  save,
  skin,
  onSkinChange,
  onShop,
  pose,
  mode,
  paused,
  busy,
  name,
  setName,
  onEgg,
  onHatch,
  onAct,
  onEvolve,
  onRefresh,
  onLearningPath,
  onLearningTask,
  onPractice,
  onArena,
  onDemo,
  onMode,
  onPause,
}: {
  config: CwConfig;
  save: CwSave | null;
  skin: string | null;
  onSkinChange: (png: string | null) => Promise<boolean>;
  onShop: () => void;
  pose: PetPose;
  mode: "fps30" | "static";
  paused: boolean;
  busy: boolean;
  name: string;
  setName: (v: string) => void;
  onEgg: (species: string) => void;
  onHatch: () => void;
  onAct: (action: string) => void;
  onEvolve: () => void;
  onRefresh: () => void;
  onLearningPath: (path: string) => void;
  onLearningTask: (taskId: string) => void;
  onPractice?: (topic: string) => void;
  onArena?: () => void;
  onDemo: (pose: string) => void;
  onMode: (m: "fps30" | "static") => void;
  onPause: () => void;
}) {
  const nextSleep = save?.sleepAvailableAt ?? 0;
  const [unlockedThrough, setUnlockedThrough] = useState(0);
  const sleepCooling = nextSleep > unlockedThrough;
  useEffect(() => {
    if (!sleepCooling) return;
    const timer = window.setTimeout(() => setUnlockedThrough(nextSleep), Math.max(0, nextSleep - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextSleep, sleepCooling]);
  if (!save)
    return (
      <div className="cw-eggs">
        <h3>先领一颗蛋</h3>
        <p className="muted">一个账号只能养一只，三种宠物的属性、成长与造型都不同。</p>
        <div className="cw-eggcards">
          {config.species.map((s) => (
            <article className="cw-eggcard" key={s.id}>
              <PetCanvas
                species={s.id}
                stage={1}
                pose="egg"
                showRoom={false}
                mode="static"
                width={192}
                label={`${s.name}的蛋`}
              />
              <h4>
                {s.name}
                <small>{s.element}</small>
              </h4>
              <p className="muted">{s.tagline}</p>
              <p className="cw-stats">
                饱食度 {s.base.hunger} · 心情 {s.base.mood} · 体力 {s.base.energy}
              </p>
              <p className="muted">三阶段：{s.stages.join(" → ")}</p>
              <p className="muted">
                新手包 {s.starter.coins} 金币 · 口粮 {s.starter.items.food ?? 0} · 零食{" "}
                {s.starter.items.snack ?? 0}
              </p>
              <button
                type="button"
                className="cw-btn cw-btn-primary"
                disabled={busy || !config.enabled}
                onClick={() => onEgg(s.id)}
              >
                领这颗蛋
              </button>
            </article>
          ))}
        </div>
      </div>
    );

  if (!save.hatched)
    return (
      <div className="cw-hatch">
        <PetCanvas
          species={save.species}
          stage={1}
          pose="egg"
          house={save.house}
          mode={mode}
          paused={paused}
          width={320}
          label={`${save.speciesName}的蛋`}
        />
        <div>
          <h3>蛋在动，给它起个名字</h3>
          <p className="muted">{save.speciesName}（{save.element}）· 名字 1~12 个字，起好名字就孵化。</p>
          <input
            className="cw-name"
            value={name}
            maxLength={12}
            placeholder="宠物名字"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="button"
            className="cw-btn cw-btn-primary"
            disabled={busy || !config.enabled}
            onClick={() => onHatch()}
          >
            孵化并起名
          </button>
        </div>
      </div>
    );

  return (
    <div className="cw-petroom">
      <div className="cw-carecol">
      <section className="cw-stagecol">
        <PetCanvas
          species={save.species}
          stage={save.stage}
          skin={skin}
          pose={pose}
          house={save.house}
          mode={mode}
          paused={paused}
          width={384}
          label={`${save.petName}（${save.stageName}）`}
        />
        <div className="cw-actions">
          <label className="cw-speed">
            渲染
            <select value={mode} onChange={(e) => onMode(e.target.value === "static" ? "static" : "fps30")}>
              <option value="fps30">30 FPS</option>
              <option value="static">静态</option>
            </select>
          </label>
          <button type="button" className="cw-btn" onClick={() => onPause()}>
            {paused ? "继续动画" : "暂停动画"}
          </button>
          <button type="button" className="cw-btn" disabled={busy} onClick={() => onRefresh()}>
            刷新状态
          </button>
        </div>
        <h3>
          {save.petName}
          <small>
            {save.speciesName} · {save.stageName}（阶段 {save.stage}/3）· {save.houseName}
          </small>
        </h3>
        <div className="cw-bars">
          {(
            [
              ["饱食度", save.hunger],
              ["心情", save.mood],
              ["体力", save.energy],
            ] as const
          ).map(([label, value]) => (
            <div className="cw-bar" key={label}>
              <span>
                {label} {value}
                <em className="muted">（{statHint(value)}）</em>
              </span>
              <span className="cw-track">
                <span className="cw-fill" style={{ width: `${value}%` }} />
              </span>
            </div>
          ))}
        </div>
        <p className="cw-stats">
          等级 {save.level} · 经验 {save.xp}
          {save.xpToNext !== null ? `（升级还需 ${save.xpToNext}）` : "（已满级）"} · 金币 {save.coins}
        </p>
        <p className="cw-bag">
          背包：
          {Object.keys(save.inventory).length
            ? Object.entries(save.inventory).map(([k, v]) => (
                <span key={k} className="cw-chip">
                  {config.shop.find(i => i.id === k)?.name ?? k} × {v}
                </span>
              ))
            : " 空的"}
        </p>
      </section>

      <section className="cw-actionscol">
        <CareGuide config={config} save={save} onShop={onShop} />
        <SkinEditor save={save} skin={skin} busy={busy || !config.enabled} onChange={onSkinChange} />
        <h4>日常动作</h4>
        <p className="muted">
          睡觉从上次成功入睡起，每 24 小时只能用一次；可以随时唤醒，但唤醒不会重置冷却。
          {sleepCooling && (
            <strong>{` 下次可睡：${new Date(nextSleep).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（北京时间）。`}</strong>
          )}
        </p>
        <div className="cw-actiongrid">
          {config.actions.map((a) => {
            const care = save.care?.[a.id];
            const item = care?.usedItem ?? a.item;
            const itemName = item ? config.shop.find(i => i.id === item)?.name ?? item : null;
            return <button
              key={a.id}
              type="button"
              className="cw-btn"
              disabled={busy || !config.enabled || !!care?.blocked || (a.id === "sleep" && (sleepCooling || save.state === "sleeping"))}
              title={care?.blocked ?? undefined}
              onClick={() => onAct(a.id)}
            >
              {a.name}{a.id === "sleep" && sleepCooling ? "（冷却中）" : ""}
              <small>
                {care?.blocked ?? (itemName ? `消耗 ${itemName}` : "无道具消耗")}
                {!care?.blocked && care && <span className="cw-action-effects">
                  {Object.entries(care.effects).filter(([, v]) => v !== 0).map(([k,v]) => `${CARE_LABEL[k] ?? k} ${v > 0 ? "+" : ""}${v}`).join(" · ") || "属性已达上限"}
                  {care.xp > 0 ? ` · 经验 +${care.xp}` : ""}
                </span>}
                {!care && Object.entries(a.needs).length > 0 && ` · 需要 ${Object.entries(a.needs).map(([k,v])=>`${CARE_LABEL[k] ?? k} ${v}`).join("、")}`}
              </small>
            </button>;
          })}
        </div>
        <h4>进化</h4>
        {save.nextStage ? (
          <p className="cw-stats">
            下一阶段 {save.stageNames[save.stage]}：需要 {save.nextStage.level} 级 + {save.nextStage.coins} 金币
            {save.canEvolve ? " · 现在可以进化" : ""}
          </p>
        ) : (
          <p className="muted">已是最终形态。</p>
        )}
        <button
          type="button"
          className="cw-btn cw-btn-primary"
          disabled={busy || !save.canEvolve}
          onClick={() => onEvolve()}
        >
          进化
        </button>
        <h4>提升体力与金币（课堂联动）</h4>
        <p className="muted">
          分层练习首次答对（纠错也算）：
          {config.rewards.practice
            .map((r) => `${r.label} +${r.coins}金币/+${r.energy}体力`)
            .join(" · ")}
          。已通过同题可继续复习；间隔至少7天后答对获得少量复习奖，其他重复不发奖。
        </p>
        <p className="muted">
          排位赛胜出：每局 +{config.rewards.arena.coins}金币 / +{config.rewards.arena.energy}体力；
          晋级成功：+{config.rewards.promotion.coins}金币 / +{config.rewards.promotion.energy}体力
          （金币享房屋倍率，体力上限 100）。
        </p>
      </section>
      </div>
      {save.learning && <GrowthBoard learning={save.learning} busy={busy || !config.enabled}
        onPath={onLearningPath} onTask={onLearningTask} onPractice={onPractice} onArena={onArena}
        onDemo={onDemo} />}
    </div>
  );
}

const CARE_LABEL: Record<string,string> = { hunger: "饱食度", mood: "心情", energy: "体力" };

function CareGuide({config,save,onShop}: {config:CwConfig;save:CwSave;onShop:()=>void}) {
  const tip = save.state === "sleeping" ? "宠物正在休息。想互动时先唤醒它。" :
    save.hunger < 40 ? (save.inventory.food ? "饱食度偏低，先喂一份口粮。" : (config.rewards.taskCare ? "口粮用完了。首次通过一个编程任务可以补充口粮，或去商店购买。" : "口粮用完了。继续学习获得金币后，可以去商店购买。")) :
    save.energy < 30 ? "体力偏低，先做一道新练习或一个编程任务补充体力。学习不会受体力限制。" :
    save.mood < 35 ? "心情偏低，体力足够时陪它玩，或给它一份零食。" :
    save.canEvolve ? "已经达到进化条件！可以进化，也可以先存金币装饰家园。" :
    "状态不错。选择一个学习技能或完成本节课目标，继续成长。";
  return <section className="cw-care-guide" aria-label="养成手册">
    <h4>📖 新手养成指南</h4>
    <p className="cw-care-tip"><strong>现在建议：</strong>{tip}</p>
    <details open>
      <summary>如何照顾和升级宠物？</summary>
      <ol>
        <li><strong>学习补给：</strong>首次通过编程任务获得金币和经验{config.rewards.taskCare ? `，额外赠送 ${config.rewards.taskCare.food} 份口粮、最多 ${config.rewards.taskCare.energy} 体力` : ""}；新题答对和成功纠错也有奖励。</li>
        <li><strong>照顾宠物：</strong>喂食提高饱食度；玩耍提高心情；训练获得经验但消耗体力和饱食度；睡觉恢复体力。按钮显示本次实际变化和不能操作的原因。</li>
        <li><strong>等级与进化：</strong>经验提升等级，满足对应等级和金币才进化；已有学习技能不会因换路线、换外观或休息消失。</li>
        <li><strong>学习技能：</strong>不同题目、真实判题通过解锁五项技能，成为不同成长方向的伙伴。课后休息、放假或答错不会让宠物掉级或死亡。</li>
        <li><strong>装饰自己的宠物：</strong>{save.skin ? `达到 ${save.skin.unlockLevel} 级即可免费选择图片外观，不影响学习成绩，不需要购买。` : "自定义外观随系统更新开放。"}</li>
      </ol>
    </details>
    <button className="cw-btn" type="button" disabled={!config.enabled} onClick={onShop}>查看口粮和道具商店</button>
  </section>;
}

function GrowthBoard({ learning, busy, onPath, onTask, onPractice, onArena, onDemo }: {
  learning: LearningView; busy: boolean; onPath: (path: string) => void;
  onTask: (taskId: string) => void; onPractice?: (topic: string) => void;
  onArena?: () => void; onDemo: (pose: string) => void;
}) {
  const unlocked = learning.skills.filter(k => k.unlocked).length;
  return <section className="cw-growth" aria-label="学习成长技能树">
    <h4>✨ 学习成长 · {unlocked}/{learning.skills.length} 项技能</h4>
    <p className="muted">掌握新知识，宠物就能解锁新技能。方向随时可选，进度不清零。</p>
    <div className="cw-growth-stats">
      <span>不同题目答对 {learning.uniqueCorrect}</span>
      <span>成功纠错 {learning.corrected}</span>
      <span>编程挑战 {learning.passedTasks}</span>
    </div>
    <h5>选择成长方向</h5>
    <div className="cw-paths">
      {learning.paths.map(p => <button key={p.id} type="button" className={learning.path === p.id ? "cw-btn cw-btn-on" : "cw-btn"}
        aria-pressed={learning.path === p.id} disabled={busy} onClick={() => onPath(p.id)}>
        {p.icon} {p.name}<small>{p.note}</small><small>专属技能：{p.capstone.name} · {p.capstone.unlocked ? "已达成" : "待解锁"}</small>
      </button>)}
    </div>
    {learning.paths.filter(p => p.id === learning.path).map(p => <div className="cw-goal" key={p.id}>
      <strong>{p.icon} 专属技能 · {p.capstone.name}</strong>
      <p>需要：{p.capstone.requires.join(" + ")} · {p.capstone.unlocked ? "已解锁" : "继续挑战"}</p>
      {p.capstone.unlocked && <button type="button" className="cw-btn" onClick={() => onDemo(p.capstone.pose)}>演示专属技能</button>}
    </div>)}
    {learning.goal && <div className="cw-goal">
      <strong>课堂目标 · 第 {learning.goal.order} 课</strong>
      <p>{learning.goal.title} · {learning.goal.completed ? "已完成 🎉" : "等待你的代码"}</p>
      <button type="button" className="cw-btn cw-btn-primary" disabled={busy} onClick={() => onTask(learning.goal!.taskId)}>
        {learning.goal.completed ? "复习任务" : "开始课堂任务"}
      </button>
      <small>首次通过按任务发奖。重复练习不重复领奖。</small>
    </div>}
    <div className="cw-skilltree">
      {learning.skills.map(skill => <article className={`cw-skill ${skill.unlocked ? "cw-skill-unlocked" : ""}`} key={skill.id}>
        <strong>{skill.icon} {skill.name}</strong> <span>{skill.unlocked ? "已解锁" : `${skill.done}/${skill.total}`}</span>
        <p>{skill.topic}</p>
        <progress value={skill.done} max={skill.total} aria-label={`${skill.name}进度`} />
        <details><summary>解锁条件</summary><ul>{skill.requirements.map(r => <li key={r.label}>
          {r.label} · {r.current}/{r.required}{!r.open && "（待教师开放）"}
        </li>)}</ul></details>
        {skill.unlocked ? <button type="button" className="cw-btn" onClick={() => onDemo(skill.pose)}>技能演示（不消耗道具）</button>
          : skill.nextTask ? <button type="button" className="cw-btn" disabled={busy} onClick={() => onTask(skill.nextTask!)}>去编程</button>
          : skill.nextPractice && onPractice ? <button type="button" className="cw-btn" disabled={busy} onClick={() => onPractice(skill.nextPractice!)}>去练习 {skill.nextPractice}</button>
          : <small>等教师开放新课后继续。</small>}
      </article>)}
    </div>
    <p className="muted">下一章：{learning.upcoming.join("、")} · 尚未开放，不影响当前成长。</p>
    {onArena && <div className="cw-goal"><strong>🤝 知识切磋</strong><p>通过答题或编程参加现有排位赛，胜出获得养成奖励；宠物不会因失利失去技能。</p>
      <button type="button" className="cw-btn" disabled={busy} onClick={onArena}>进入排位赛</button></div>}
  </section>;
}

function ShopBoard({
  config,
  save,
  busy,
  onBuy,
  onHouse,
}: {
  config: CwConfig;
  save: CwSave | null;
  busy: boolean;
  onBuy: (item: string, qty: number) => void;
  onHouse: (house: string) => void;
}) {
  const [qty, setQty] = useState(1);
  if (!save) return <p className="cw-warn">先领蛋并孵化，商店才会记账。</p>;
  return (
    <div className="cw-shop">
      <h3>商店</h3>
      <p className="cw-stats">
        金币 {save.coins} · 当前住处 {save.houseName}
      </p>
      <label className="cw-speed">
        数量
        <select value={qty} onChange={(e) => setQty(Math.max(1, Math.min(20, Number(e.target.value))))}>
          {[1, 2, 5, 10, 20].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <div className="cw-shopgrid">
        {config.shop.map((item) => (
          <article className="cw-shopcard" key={item.id}>
            <h4>{item.name}</h4>
            <p className="muted">{item.note}</p>
            <p className="cw-stats">
              {item.price} 金币 · 库存 {save.inventory[item.id] ?? 0}
            </p>
            <button
              type="button"
              className="cw-btn"
              disabled={busy || !config.enabled || save.coins < item.price * qty}
              onClick={() => onBuy(item.id, qty)}
            >
              买 {qty} 个
            </button>
          </article>
        ))}
      </div>
      <h3>房屋</h3>
      <p className="muted">房屋影响任务、分层练习与排位胜出的金币倍率，由服务端计算。</p>
      <div className="cw-shopgrid">
        {config.houses.map((h) => (
          <article className="cw-shopcard" key={h.id}>
            <h4>
              {h.name}
              {save.house === h.id && <em className="cw-chip"> 现在住这里</em>}
            </h4>
            <p className="muted">{h.note}</p>
            <p className="cw-stats">
              {h.price} 金币 · 金币倍率 {h.rewardRate}
            </p>
            <button
              type="button"
              className="cw-btn"
              disabled={busy || !config.enabled || save.house === h.id || save.coins < h.price}
              onClick={() => onHouse(h.id)}
            >
              {save.house === h.id ? "已入住" : "换这里住"}
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
