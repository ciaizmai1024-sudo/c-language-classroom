// CodeWorld 教学任务区：任务列表 + 代码编辑 + Worker 预览事件游标 + 服务端正式判题。
// 预览只用于自测（用例来自任务公开用例、场景变量可在本地试改），
// 是否通过、发多少奖励只认 POST /api/codeworld/tasks/submit 返回的服务端结果。
import { useEffect, useMemo, useRef, useState } from "react";
import { codeworldApi, type CwCaseResult, type CwSave, type CwSubmitView, type CwTask } from "./api";
import { PetCanvas, type PetPose } from "./PetCanvas";
import { ACTION_FX, PreviewSession, SPEEDS, buildTrace } from "./previewSession.mjs";
import type { ExecEvent } from "../../lib/codeworld/interpreter.mjs";

interface TaskBoardProps {
  tasks: CwTask[];
  initialTaskId?: string;
  skin?: string | null;
  save: CwSave | null;
  limits: Record<string, number>;
  onSaved: (save: CwSave) => void;
  onTasks: (tasks: CwTask[]) => void;
  onError: (message: string) => void;
}

const EMPTY_TRACE = buildTrace([], 0);
const KIND_LABEL: Record<CwTask["kind"], string> = {
  observe: "观察",
  predict: "预测输出",
  edit: "改错",
  blank: "填空",
  compose: "拼接",
  free: "综合编写",
};

export function TaskBoard({ tasks, save, limits, onSaved, onTasks, onError, initialTaskId, skin }: TaskBoardProps) {
  const [taskId, setTaskId] = useState(initialTaskId ?? tasks[0]?.id ?? "");
  const task = tasks.find((t) => t.id === taskId) ?? tasks[0];
  const [codeByName, setCodeByName] = useState<Record<string, string>>({});
  const code = codeByName[task?.id ?? ""] ?? task?.starter ?? "";
  const [caseIndex, setCaseIndex] = useState(0);
  const [caseOverrides, setCaseOverrides] = useState<Record<string, string>>({});
  const [sessionState, setSessionState] = useState({
    applied: 0,
    total: 0,
    busy: false,
    running: false,
    finished: true,
    hasRun: false,
    status: null as string | null,
    error: null as { message?: string; line?: number } | null,
  });
  const [trace, setTrace] = useState(EMPTY_TRACE);
  const [recentEvents, setRecentEvents] = useState<ExecEvent[]>([]);
  const [previewPose, setPreviewPose] = useState<PetPose>("idle");
  const [previewNote, setPreviewNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [view, setView] = useState<CwSubmitView | null>(null);
  const fxTimer = useRef<number | null>(null);
  const sessionRef = useRef<PreviewSession | null>(null);

  const publicCases = task?.cases ?? [];
  const activeCase = publicCases[Math.min(caseIndex, Math.max(0, publicCases.length - 1))];

  const caseVars = Object.fromEntries(Object.entries(activeCase?.inputs?.vars ?? {})
    .map(([key, value]) => [key, caseOverrides[key] ?? String(value)]));

  // Worker：动态创建，组件卸载必须 terminate（Worker 内同步执行，取消只能靠 terminate）。
  const [speed, setSpeed] = useState(SPEEDS[1].ms);
  useEffect(() => {
    const s = new PreviewSession({
      createWorker: () =>
        new Worker(new URL("./preview.worker.ts", import.meta.url), { type: "module" }),
      onState: (state) => {
        setSessionState({
          applied: state.applied,
          total: state.total,
          busy: state.busy,
          running: state.running,
          finished: state.finished,
          hasRun: state.hasRun,
          status: state.status,
          error: state.error ?? null,
        });
        setTrace(buildTrace(s.events, s.cursor));
        setRecentEvents(s.events.slice(Math.max(0, s.cursor - 12), s.cursor));
      },
      onAction: (event, speedMs) => {
        const fx = (ACTION_FX[event.action ?? ""] ?? "idle") as PetPose;
        setPreviewPose(fx);
        if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
        fxTimer.current = window.setTimeout(() => setPreviewPose("idle"), Math.max(600, speedMs * 2));
      },
      onError: (err) => setPreviewNote(err.message ?? "预览消息不正确"),
    });
    sessionRef.current = s;
    return () => {
      s.dispose();
      sessionRef.current = null;
      if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
    };
  }, []);

  async function runPreview() {
    const session = sessionRef.current;
    if (!task || !session) return;
    setPreviewNote("");
    setPreviewPose("idle");
    const vars: Record<string, number> = {};
    for (const [key, value] of Object.entries(caseVars)) {
      const n = Number(value);
      if (!value.trim() || !Number.isInteger(n) || n < -2147483648 || n > 2147483647) {
        setPreviewNote(`${key} 需要填写 int 范围内的整数。`);
        return;
      }
      vars[key] = n;
    }
    const result = await session.load(code, { vars, actions: activeCase?.inputs?.actions ?? [] }, limits);
    if (sessionRef.current !== session) return;
    if (result.status === "cancelled") {
      setPreviewNote("预览已取消（Worker 已终止）。");
      return;
    }
    if (result.status === "rejected" || !result.ok) {
      const e = result.error;
      setPreviewNote(
        e ? `${e.message}${e.line ? `（第 ${e.line} 行）` : ""}` : "预览没有正常结束。",
      );
    } else {
      setPreviewNote(`预览载入完成，共 ${result.events.length} 条事件。`);
    }
  }

  const locked = !!task?.locked;
  const canPreview = !!task && !locked;
  const hasEvents = sessionState.total > 0;

  const lineInfo = useMemo(() => {
    const lines = code.split("\n");
    const starts: number[] = [];
    let acc = 0;
    for (const line of lines) {
      starts.push(acc);
      acc += line.length + 1;
    }
    const lineOf = (offset: number) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    const skip = new Set<number>();
    for (const r of trace.skipRanges) {
      for (let l = lineOf(r.offset); l <= lineOf(Math.max(r.offset, r.end - 1)); l++) skip.add(l);
    }
    return { lines, skip };
  }, [code, trace.skipRanges]);

  const lastAction = trace.actions[trace.actions.length - 1];

  async function submit() {
    if (!task) return;
    setSubmitting(true);
    try {
      const result = await codeworldApi.submit(task.id, code);
      setView(result);
      const fresh = await codeworldApi.save();
      if (fresh.save) onSaved(fresh.save);
      const list = await codeworldApi.tasks();
      onTasks(list.tasks);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!task) return <p className="empty-state">这个知识包还没有任务。</p>;

  return (
    <div className="cw-tasks">
      <ol className="cw-tasklist" aria-label="任务列表">
        {tasks.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              className={`cw-taskitem ${t.id === task.id ? "active" : ""}`}
              disabled={submitting || sessionState.busy}
              onClick={() => {
                if (t.id === task.id) return;
                sessionRef.current?.clear();
                setTaskId(t.id);
                setCaseIndex(0);
                setCaseOverrides({});
                setView(null);
                setPreviewNote("");
                if (fxTimer.current !== null) window.clearTimeout(fxTimer.current);
                setPreviewPose("idle");
              }}
            >
              <span className="cw-taskno">{String(t.order).padStart(2, "0")}</span>
              <span className="cw-tasktitle">
                {t.title}
                {t.locked && <em className="cw-lock">未开放</em>}
              </span>
              <span className="cw-taskstate">
                {t.progress?.passed
                  ? "已通过"
                  : t.progress
                    ? `${t.progress.passedCases}/${t.progress.totalCases}`
                    : "未做"}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="cw-taskmain">
        <h3>
          {String(task.order).padStart(2, "0")} · {task.title}
          <small>
            {task.topic} · {task.id} · {KIND_LABEL[task.kind] ?? task.kind} · 奖励 {task.reward.coins} 金币 / {task.reward.xp} 经验
            {task.progress?.stale ? " · 题目已更新，进度标记为待重做" : ""}
          </small>
        </h3>
        <p className="cw-brief">{task.brief}</p>
        <p className="muted cw-scenario">{task.scenario}</p>
        {task.skills.length > 0 && (
          <p className="cw-skills">
            {task.skills.map((s) => (
              <span key={s} className="cw-chip">
                {s}
              </span>
            ))}
          </p>
        )}

        <div className="cw-grid">
          <section className="cw-editor">
            <h4>代码</h4>
            <textarea
              className="cw-code"
              aria-label="教学代码"
              spellCheck={false}
              value={code}
              rows={14}
              onChange={(e) => setCodeByName((c) => ({ ...c, [task.id]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key !== "Tab") return;
                e.preventDefault();
                const el = e.currentTarget;
                const from = el.selectionStart;
                const next = `${code.slice(0, from)}  ${code.slice(el.selectionEnd)}`;
                setCodeByName((c) => ({ ...c, [task.id]: next }));
                requestAnimationFrame(() => el.setSelectionRange(from + 2, from + 2));
              }}
            />
            <p className="muted cw-hint">
              支持 int 声明与赋值、if / else if / else、switch / case / default / break、printf(&quot;%d&quot; / &quot;%%&quot;)。
              可用动作：feed() 喂食、play() 陪玩、train() 训练、sleep() 睡觉、wake() 唤醒、cheer() 欢呼、clean() 清洁、walk(步数)、turn(方向)。
              场景变量只读，不能赋值；长度上限 {limits.maxSourceChars} 字。
            </p>
            <div className="cw-actions">
              <button
                type="button"
                className="cw-btn cw-btn-primary"
                disabled={!canPreview || sessionState.busy}
                onClick={() => void runPreview()}
              >
                {sessionState.busy ? "正在预览…" : "用 Worker 预览"}
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!canPreview || submitting}
                onClick={() => void submit()}
              >
                {submitting ? "提交判题中…" : "提交（服务端判题）"}
              </button>
            </div>
            {locked && <p className="cw-warn">课堂模式只开放到当前进度，这还没轮到。</p>}
          </section>

          <section className="cw-run">
            <h4>
              预览控制
              <small>
                {sessionState.applied}/{sessionState.total} 条事件
                {sessionState.status ? ` · ${sessionState.status}` : ""}
              </small>
            </h4>
            <div className="cw-actions">
              <button
                type="button"
                className="cw-btn"
                disabled={!hasEvents || trace.applied >= trace.total}
                onClick={() => sessionRef.current?.step()}
              >
                单步
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!hasEvents || sessionState.running}
                onClick={() => sessionRef.current?.auto()}
              >
                自动
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!sessionState.running}
                onClick={() => sessionRef.current?.pause()}
              >
                暂停
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!hasEvents || sessionState.running || trace.applied >= trace.total}
                onClick={() => sessionRef.current?.auto()}
              >
                继续
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!hasEvents}
                onClick={() => {
                  sessionRef.current?.reset();
                  setPreviewPose("idle");
                }}
              >
                重置
              </button>
              <button
                type="button"
                className="cw-btn"
                disabled={!hasEvents}
                onClick={() => sessionRef.current?.finish()}
              >
                跑完
              </button>
            </div>
            <label className="cw-speed">
              速度
              <select
                value={String(speed)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSpeed(next);
                  sessionRef.current?.setSpeed(next);
                }}
              >
                {SPEEDS.map((s) => (
                  <option key={s.id} value={s.ms}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {previewNote && <p className="cw-warn">{previewNote}</p>}

            <PetCanvas
              species={save?.species ?? "tanko"}
              skin={skin}
              stage={save?.stage ?? 1}
              pose={previewPose}
              house={save?.house ?? "nest"}
              mode="fps30"
              label="预览中的宠物"
              width={288}
            />
            <p className="muted">
              动画只跟 action 事件同步，不改存档：
              {lastAction
                ? ` 最后动作 ${lastAction.action}(${lastAction.args.join(",")}) @ 第 ${lastAction.line} 行`
                : " 还没有动作"}
            </p>
          </section>
        </div>

        <div className="cw-grid">
          <section className="cw-trace">
            <h4>执行轨迹（行高亮 / 跳过分支灰显）</h4>
            <pre className="cw-lines">
              {lineInfo.lines.map((line, i) => {
                const no = i + 1;
                const cls =
                  no === trace.activeLine
                    ? "active"
                    : lineInfo.skip.has(no)
                      ? "skip"
                      : trace.doneLines.has(no)
                        ? "done"
                        : "";
                return (
                  <span key={no} className={`cw-line ${cls}`}>
                    <span className="cw-lineno">{no}</span>
                    <span className="cw-linetext">{line || " "}</span>
                  </span>
                );
              })}
            </pre>
          </section>

          <section className="cw-panels">
            <h4>程序预览用例（客户端自测，不作数）</h4>
            <div className="cw-cases">
              {publicCases.map((c, i) => (
                <button
                  key={c.name}
                  type="button"
                  className={`cw-btn ${i === caseIndex ? "cw-btn-on" : ""}`}
                  onClick={() => {
                    setCaseIndex(i);
                    setCaseOverrides({});
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <p className="muted">
              公开用例来自服务端；改下面的场景变量只影响本地预览，正式用例由服务端持有，不会碰到你的存档。
            </p>
            <div className="cw-vars">
              {Object.entries(caseVars).map(([k, v]) => (
                <label key={k} className="cw-var">
                  {k}
                  <input
                    value={v}
                    inputMode="numeric"
                    onChange={(e) => setCaseOverrides((c) => ({ ...c, [k]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            {activeCase?.expect && (
              <p className="cw-expect">
                期望：动作 [{(activeCase.expect.actions ?? []).join(" ")}]
                {activeCase.expect.output ? ` · 输出 ${activeCase.expect.output}` : ""}
              </p>
            )}

            <h4>变量</h4>
            <pre className="cw-dump">
              {Object.keys(trace.vars).length
                ? Object.entries(trace.vars)
                    .map(([k, v]) => `${k} = ${v}`)
                    .join("\n")
                : "（还没有变量）"}
            </pre>
            <h4>输出</h4>
            <pre className="cw-dump">{trace.output || "（无输出）"}</pre>
            <h4>判断</h4>
            <pre className="cw-dump">
              {trace.conditions.length
                ? trace.conditions
                    .map((c) => `第 ${c.line} 行 ${c.source} → ${c.result}`)
                    .join("\n")
                : "（还没有判断）"}
            </pre>
            <h4>事件流</h4>
            <ol className="cw-events">
              {recentEvents.map((e) => (
                  <li key={e.seq} style={{ paddingLeft: `${e.depth * 10}px` }}>
                    <span className="cw-etype">{e.type}</span>
                    <span className="muted">
                      {" "}
                      第 {e.line} 行 {e.source ?? e.text ?? e.action ?? ""}
                      {e.value !== undefined ? ` = ${e.value}` : ""}
                    </span>
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <section className="cw-verdict">
          <h4>
            服务端判题结果
            <small>只有这里的结论会发奖励</small>
          </h4>
          {!view && <p className="muted">还没提交过。提交后由服务端重跑全部用例（含隐藏用例）。</p>}
          {view && (
            <>
              <p className={view.result.passed ? "cw-pass" : "cw-fail"}>
                {view.result.passed ? "全部通过" : `通过 ${view.result.passedCases}/${view.result.totalCases} 个用例`}
                {view.result.reason === "missing-keywords"
                  ? ` · 本题要求使用语法关键字：${view.result.missingPieces.join(" / ")}`
                  : view.result.reason === "missing-pieces"
                    ? ` · 缺少题目要求的片段：${view.result.missingPieces.join(" / ")}`
                    : view.result.reason
                      ? ` · ${view.result.reason}`
                      : ""}
              </p>
              {view.rewarded && view.reward && (
                <p className="cw-reward">
                  首次通过奖励：+{view.reward.coins} 金币、+{view.reward.xp} 经验{view.reward.energy ? `、+${view.reward.energy} 体力` : ""}{view.reward.items?.food ? `、口粮 ×${view.reward.items.food}` : ""}（服务端发放，已入账）
                </p>
              )}
              {!view.rewarded && view.result.passed && (
                <p className="muted">这题之前已经通过，奖励不重复发。</p>
              )}
              <ul className="cw-caseresults">
                {view.result.cases.map((c: CwCaseResult) => (
                  <li key={c.name}>
                    <span className={c.passed ? "cw-dot pass" : "cw-dot fail"} />
                    {c.name}
                    <span className="muted">
                      {" "}
                      {c.public
                        ? `动作 [${c.got?.actions.join(" ")}] · 状态 ${c.status} · ${c.elapsedMs}ms`
                        : "隐藏用例"}
                    </span>
                    {!c.passed && c.misses?.length
                      ? ` · 差异 ${c.misses.map((m) => `${m.field}: 期望 ${JSON.stringify(m.want)}，实际 ${JSON.stringify(m.got)}`).join("；")}`
                      : ""}
                    {!c.passed && c.got?.error ? ` · ${c.got.error}` : ""}
                  </li>
                ))}
              </ul>
              <p className="muted">
                判题版本 {view.result.taskRev} · {view.result.judgedBy} · 你的尝试次数 {view.progress.attempts}
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
