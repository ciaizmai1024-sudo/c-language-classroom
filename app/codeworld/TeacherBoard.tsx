// 教师侧界面：逐班开关、课堂模式与开放进度、班级统计、提交记录与重判、奖励流水。
// 只用 app/codeworld/api.ts 里已有的接口，不改服务端；重判不发奖、不改存档（服务端保证）。
import { useCallback, useEffect, useState } from "react";
import {
  codeworldApi,
  type CwConfig,
  type RejudgeView,
  type TeacherAuditRow,
  type TeacherClass,
  type TeacherStudent,
  type TeacherSubmission,
} from "./api";

const KIND_LABEL: Record<TeacherAuditRow["kind"], string> = {
  task: "任务",
  practice: "分层练习",
  arena: "排位胜出",
  promotion: "晋级成功",
  hatch: "孵化新手包",
};

interface TeacherBoardProps {
  config: CwConfig;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export function TeacherBoard({ config, onError, onNotice }: TeacherBoardProps) {
  const [classes, setClasses] = useState<TeacherClass[]>([]);
  const [cls, setCls] = useState("");
  const [students, setStudents] = useState<TeacherStudent[]>([]);
  const [subs, setSubs] = useState<TeacherSubmission[]>([]);
  const [audit, setAudit] = useState<TeacherAuditRow[]>([]);
  const [rejudge, setRejudge] = useState<Record<string, RejudgeView>>({});
  const [busy, setBusy] = useState(false);

  const loadClass = useCallback(async (name: string) => {
    setCls(name);
    try {
      const [s, sub, aud] = await Promise.all([
        codeworldApi.teacherSummary(name),
        codeworldApi.teacherSubmissions(name),
        codeworldApi.teacherAudit(name),
      ]);
      setStudents(s.students);
      setSubs(sub);
      setAudit(aud);
      setRejudge({});
    } catch (e) {
      onError((e as Error).message);
    }
  }, [onError]);

  useEffect(() => {
    let active = true;
    void codeworldApi.teacherClasses().then(async ({ classes: rows }) => {
      if (!active) return;
      setClasses(rows);
      if (!rows[0]) return;
      setBusy(true);
      try {
        await loadClass(rows[0].class);
      } finally {
        if (active) setBusy(false);
      }
    }).catch((e: Error) => {
      if (active) onError(e.message);
    });
    return () => { active = false; };
  }, [loadClass, onError]);

  async function toggle(
    row: TeacherClass,
    patch: { enabled?: boolean; classroomMode?: boolean; maxOrder?: number },
  ) {
    try {
      const next = await codeworldApi.setClass({
        class: row.class,
        enabled: patch.enabled ?? !!row.enabled,
        classroomMode: patch.classroomMode ?? !!row.classroomMode,
        maxOrder: patch.maxOrder ?? row.maxOrder,
      });
      setClasses((list) => list.map((r) => (r.class === next.class ? next : r)));
      onNotice(`${next.class}：${next.enabled ? "已开放" : "已关闭"}${next.classroomMode ? ` · 开放到第 ${next.maxOrder} 课` : ""}`);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  async function doRejudge(userId: string, taskId: string) {
    try {
      const v = await codeworldApi.rejudge(userId, taskId);
      setRejudge((r) => ({ ...r, [`${userId}:${taskId}`]: v }));
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <div className="cw-teacher">
      <section>
        <h3>班级开关</h3>
        <p className="muted">
          默认关闭；关掉不删游戏数据。任务版本 {config.taskRev}，共 {config.taskCount} 课。
        </p>
        <table>
          <thead>
            <tr>
              <th>班级</th>
              <th>学生 / 已领宠物</th>
              <th>CodeWorld</th>
              <th>课堂模式</th>
              <th>开放到第几课（课堂目标）</th>
              <th>最后修改</th>
            </tr>
          </thead>
          <tbody>
            {classes.length === 0 && (
              <tr>
                <td colSpan={6}>还没有学生班级，先用账号工具建班里的学生。</td>
              </tr>
            )}
            {classes.map((row) => (
              <tr key={row.class}>
                <td>{row.class}</td>
                <td>
                  {row.students} / {row.saves}
                </td>
                <td>
                  <button
                    type="button"
                    className={row.enabled ? "cw-btn cw-btn-on" : "cw-btn"}
                    disabled={busy}
                    onClick={() => void toggle(row, { enabled: !row.enabled })}
                  >
                    {row.enabled ? "开放中，点击关闭" : "已关闭，点击开放"}
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className={row.classroomMode ? "cw-btn cw-btn-on" : "cw-btn"}
                    disabled={busy}
                    onClick={() => void toggle(row, { classroomMode: !row.classroomMode })}
                  >
                    {row.classroomMode ? "课堂模式开" : "课堂模式关"}
                  </button>
                </td>
                <td>
                  <select
                    value={row.maxOrder}
                    disabled={busy}
                    onChange={(e) =>
                      void toggle(row, { maxOrder: Number(e.target.value), enabled: true })
                    }
                  >
                    {Array.from({ length: config.taskCount }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        第 {n} 课
                      </option>
                    ))}
                  </select>
                </td>
                <td className="muted">
                  {row.updatedBy || "—"}
                  {row.classroomMode ? ` · 已开放 ${row.maxOrder} 课` : " · 全部已启用任务"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h3>班级统计</h3>
        <div className="cw-actions">
          {classes.map((row) => (
            <button
              key={row.class}
              type="button"
              className={row.class === cls ? "cw-btn cw-btn-on" : "cw-btn"}
              onClick={() => void loadClass(row.class)}
            >
              {row.class}
            </button>
          ))}
        </div>
        {!cls && <p className="muted">还没有可统计的班级。</p>}
        {cls && (
          <>
            <table>
              <thead>
                <tr>
                  <th>学号</th>
                  <th>姓名</th>
                  <th>宠物阶段 / 等级 / 金币</th>
                  <th>提交次数</th>
                  <th>已通过任务</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td>{s.id}</td>
                    <td>{s.name}</td>
                    <td>
                      {s.has_save ? `${s.stage ?? 1} 阶 / ${s.level ?? 1} 级 / ${s.coins ?? 0} 金币` : "还没领宠物"}
                    </td>
                    <td>{s.submissions}</td>
                    <td>{s.passed_tasks}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h4>最近提交（可重判，重判不发奖）</h4>
            <table>
              <thead>
                <tr>
                  <th>学号</th>
                  <th>任务</th>
                  <th>结果</th>
                  <th>状态</th>
                  <th>代码</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {subs.length === 0 && (
                  <tr>
                    <td colSpan={6}>这个班还没有任务提交。</td>
                  </tr>
                )}
                {subs.map((s) => {
                  const key = `${s.user_id}:${s.task_id}`;
                  return (
                    <tr key={s.id}>
                      <td>
                        {s.user_id}
                        <br />
                        <span className="muted">{s.name}</span>
                      </td>
                      <td>{s.task_id}</td>
                      <td>
                        {s.passed ? "通过" : `${s.passed_cases}/${s.total_cases}`}
                        <br />
                        <span className="muted">{s.task_rev}</span>
                      </td>
                      <td>{s.status}</td>
                      <td className="cw-codecell">
                        <pre>{s.code}</pre>
                        {rejudge[key] && (
                          <p className="cw-rejudge">
                            重判：{rejudge[key].result.passed ? "通过" : "未通过"}
                            {rejudge[key].result.reason ? ` · ${rejudge[key].result.reason}` : ""} ·{" "}
                            {rejudge[key].rewardHint}
                          </p>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="cw-btn"
                          disabled={busy}
                          onClick={() => void doRejudge(s.user_id, s.task_id)}
                        >
                          按当前题目重判
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h4>奖励流水（谁、因为什么、发了多少）</h4>
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>学生</th>
                  <th>来源</th>
                  <th>金币</th>
                  <th>体力</th>
                  <th>经验</th>
                  <th>键</th>
                </tr>
              </thead>
              <tbody>
                {audit.length === 0 && (
                  <tr>
                    <td colSpan={7}>还没有奖励流水。</td>
                  </tr>
                )}
                {audit.map((a) => (
                  <tr key={a.key}>
                    <td>{new Date(a.created).toLocaleString("zh-CN")}</td>
                    <td>{a.name}</td>
                    <td>{KIND_LABEL[a.kind] ?? a.kind}</td>
                    <td>{a.coins}</td>
                    <td>{a.energy ? `+${a.energy}` : "—"}</td>
                    <td>{a.xp}</td>
                    <td className="muted">{a.key}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
