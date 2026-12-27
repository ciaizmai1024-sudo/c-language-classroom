// CodeWorld 界面入口（这一段只做界面，不改服务端）。
// 只在用户点击 CodeWorld 页签时由 app/page.tsx 动态 import 进来，首屏不会下载这个模块。
// 所有状态、金币、道具、进化、奖励都只认 /api/codeworld/* 的返回值；界面不自己算账。
import { useCallback, useEffect, useRef, useState } from "react";
import "./codeworld.css";
import { codeworldApi, type CwConfig, type CwSave, type CwTask } from "./api";
import { PetCanvas, type PetPose } from "./PetCanvas";
import { PET_FX_MS, fxAfterAction, poseForSave, statHint } from "./petPose.mjs";
import { TaskBoard } from "./TaskBoard";
import { TeacherBoard } from "./TeacherBoard";

interface CodeWorldAppProps {
  user: { id: string; name: string; role: string };
}

type Panel = "pet" | "tasks" | "shop" | "teacher";

export function CodeWorldApp({ user }: CodeWorldAppProps) {
  const [config, setConfig] = useState<CwConfig | null>(null);
  const [save, setSave] = useState<CwSave | null>(null);
  const [tasks, setTasks] = useState<CwTask[]>([]);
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
                  `${action}：饱食度 ${v.save.hunger}、心情 ${v.save.mood}、体力 ${v.save.energy}` +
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
              save={save}
              limits={config.limits}
              onSaved={(s) => setSave(s)}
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
  onMode,
  onPause,
}: {
  config: CwConfig;
  save: CwSave | null;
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
      <section className="cw-stagecol">
        <PetCanvas
          species={save.species}
          stage={save.stage}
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
                  {k} × {v}
                </span>
              ))
            : " 空的"}
        </p>
      </section>

      <section className="cw-actionscol">
        <h4>日常动作（服务端算账）</h4>
        <p className="muted">
          睡觉从上次成功入睡起，每 24 小时只能用一次；可以随时唤醒，但唤醒不会重置冷却。
          {sleepCooling && (
            <strong>{` 下次可睡：${new Date(nextSleep).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}（北京时间）。`}</strong>
          )}
        </p>
        <div className="cw-actiongrid">
          {config.actions.map((a) => (
            <button
              key={a.id}
              type="button"
              className="cw-btn"
              disabled={busy || !config.enabled || (a.id === "sleep" && (sleepCooling || save.state === "sleeping"))}
              onClick={() => onAct(a.id)}
            >
              {a.name}{a.id === "sleep" && sleepCooling ? "（冷却中）" : ""}
              <small>
                {a.item ? `消耗 ${a.item}` : "无消耗"}
                {Object.entries(a.needs).length
                  ? ` · 需要 ${Object.entries(a.needs).map(([k, v]) => `${k} ${v}`).join("、")}`
                  : ""}
              </small>
            </button>
          ))}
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
          分层练习答对：
          {config.rewards.practice
            .map((r) => `${r.label} +${r.coins}金币/+${r.energy}体力`)
            .join(" · ")}
          。
        </p>
        <p className="muted">
          排位赛胜出：每局 +{config.rewards.arena.coins}金币 / +{config.rewards.arena.energy}体力；
          晋级成功：+{config.rewards.promotion.coins}金币 / +{config.rewards.promotion.energy}体力
          （金币享房屋倍率，体力上限 100）。
        </p>
      </section>
    </div>
  );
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
