// CodeWorld 预览会话（纯逻辑，不依赖浏览器 DOM，可在 node 测试里用假 Worker 驱动）。
// Worker 一次执行返回全部事件，宿主用事件游标（cursor）逐条消费，实现单步/自动/暂停/继续/重置。
// 取消与卸载：terminate() 后重建 Worker；所有定时器在 pause/reset/dispose 里清理。

/** 解释器白名单动作 -> 宠物动画状态（预览用，不改存档）。 */
export const ACTION_FX = Object.freeze({
  feed: 'eat',
  snack: 'eat',
  play: 'happy',
  train: 'train',
  sleep: 'sleep',
  wake: 'idle',
  cheer: 'happy',
  clean: 'happy',
  walk: 'walk',
  turn: 'idle',
});

export const SPEEDS = Object.freeze([
  { id: 'slow', label: '慢（600ms/步）', ms: 600 },
  { id: 'normal', label: '正常（280ms/步）', ms: 280 },
  { id: 'fast', label: '快（90ms/步）', ms: 90 },
  { id: 'instant', label: '极快（20ms/步）', ms: 20 },
]);

/** 把 events[0..cursor) 折叠成界面要用的轨迹（行高亮、变量、输出、动作、判断）。 */
export function buildTrace(events, cursor) {
  const trace = {
    applied: 0,
    total: events.length,
    activeLine: 0,
    activeEvent: null,
    doneLines: new Set(),
    skipLines: new Set(),
    skipRanges: [],
    depth: 0,
    vars: {},
    scenarioVars: {},
    output: '',
    actions: [],
    conditions: [],
    declarations: [],
    error: null,
    finished: false,
  };
  for (let i = 0; i < Math.min(cursor, events.length); i++) {
    const e = events[i];
    trace.applied = i + 1;
    trace.activeEvent = e;
    if (e.line && e.offset !== null) trace.doneLines.add(e.line);
    if (e.line) trace.activeLine = e.line;
    trace.depth = e.depth;
    if (e.vars) trace.vars = e.vars;
    switch (e.type) {
      case 'program_start':
        trace.scenarioVars = e.scenarioVars ?? {};
        break;
      case 'declare':
      case 'assign':
        trace.declarations.push({ line: e.line, text: e.source ?? e.var, value: e.value });
        break;
      case 'condition':
        trace.conditions.push({
          line: e.line,
          source: e.source ?? '',
          value: e.value,
          result: e.result,
        });
        break;
      case 'skip':
        if (e.line) trace.skipLines.add(e.line);
        if (e.offset !== null && e.end !== null) trace.skipRanges.push({ offset: e.offset, end: e.end, line: e.line });
        break;
      case 'action':
        trace.actions.push({
          line: e.line,
          action: e.action,
          args: e.args ?? [],
          origin: e.origin ?? 'program',
          fx: ACTION_FX[e.action] ?? 'idle',
        });
        break;
      case 'output':
        trace.output += e.text ?? '';
        break;
      case 'program_error':
        trace.error = e.error ?? null;
        trace.finished = true;
        break;
      case 'program_end':
        trace.finished = true;
        break;
      default:
        break;
    }
  }
  return trace;
}

export class PreviewSession {
  /** createWorker 由界面提供（真正的 Worker），测试里换成假 Worker。 */
  constructor({ createWorker, onState, onAction, onError }) {
    this.createWorker = createWorker;
    this.onState = onState ?? (() => {});
    this.onAction = onAction ?? (() => {});
    this.onError = onError ?? (() => {});
    this.worker = null;
    this.events = [];
    this.result = null;
    this.cursor = 0;
    this.running = false; // 自动播放中
    this.busy = false; // 正在等 Worker 返回
    this.timer = null;
    this.pending = new Map();
    this.msgId = 0;
    this.disposed = false;
    this.speedMs = SPEEDS[1].ms;
  }

  ensureWorker() {
    if (this.worker || this.disposed) return this.worker;
    const worker = this.createWorker();
    worker.addEventListener('message', (event) => {
      if (this.worker === worker) this.onMessage(event.data);
    });
    const failed = () => {
      if (this.worker === worker) this.rejectWorker('预览 Worker 无法运行，请重新预览。');
    };
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', failed);
    this.worker = worker;
    return worker;
  }

  onMessage(data) {
    if (!data || typeof data !== 'object') return;
    const id = typeof data.id === 'string' ? data.id : null;
    if (data.type === 'pong') return;
    if (data.type === 'rejected') {
      this.busy = false;
      const resolve = id === null ? null : this.pending.get(id);
      this.pending.delete(id ?? '');
      const error = data.error ?? { code: 'static', message: '预览消息不正确', line: 0, column: 0 };
      this.onError(error);
      this.emit();
      resolve?.({ status: 'rejected', error, events: [] });
      return;
    }
    if (data.type !== 'previewed') return;
    const resolve = this.pending.get(data.id);
    this.pending.delete(data.id);
    this.busy = false;
    const result = data.result;
    this.result = result;
    this.events = result.events ?? [];
    this.cursor = 0;
    this.emit();
    resolve?.(result);
  }

  emit() {
    this.onState({
      applied: this.cursor,
      total: this.events.length,
      busy: this.busy,
      running: this.running,
      finished: this.cursor >= this.events.length,
      hasRun: this.result !== null,
      status: this.result?.status ?? null,
      error: this.result?.error ?? null,
    });
  }

  rejectWorker(message) {
    const error = { code: 'worker', message, line: 0, column: 0 };
    for (const resolve of this.pending.values()) resolve({ status: 'rejected', events: [], error });
    this.pending.clear();
    this.cancelRun();
    this.onError(error);
  }

  /** 跑一次解释器，拿到全部事件（游标复位到 0）。 */
  load(source, inputs, limits) {
    if (this.disposed) return Promise.resolve({ status: 'cancelled', events: [], error: null });
    this.stopTimer();
    this.running = false;
    const id = `cw${++this.msgId}`;
    this.busy = true;
    this.events = [];
    this.result = null;
    this.cursor = 0;
    this.emit();
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      try {
        this.ensureWorker().postMessage({ type: 'preview', id, source, inputs, limits });
      } catch {
        this.rejectWorker('无法启动预览 Worker，请重新预览。');
      }
    });
  }

  /** 消费一条事件；返回 {done, event}。动作事件会通知界面做同步动画。 */
  step() {
    if (this.cursor >= this.events.length) {
      this.stopTimer();
      this.running = false;
      this.emit();
      return { done: true, event: null };
    }
    const event = this.events[this.cursor];
    this.cursor += 1;
    if (event.type === 'action' && (event.origin ?? 'program') === 'program')
      this.onAction(event, this.speedMs);
    if (this.cursor >= this.events.length) {
      this.stopTimer();
      this.running = false;
    }
    this.emit();
    return { done: this.cursor >= this.events.length, event };
  }

  stepTo(actionType) {
    // 单步到下一条动作事件（含），用于「跟着游戏动作走」的读法。
    let guard = 0;
    while (this.cursor < this.events.length && guard++ < 5000) {
      const r = this.step();
      if (r.event?.type === actionType) break;
      if (r.done) break;
    }
  }

  auto(ms) {
    if (this.disposed || typeof setInterval !== 'function') return false;
    if (ms) this.speedMs = ms;
    if (!this.events.length || this.cursor >= this.events.length) return false;
    this.stopTimer();
    this.running = true;
    this.timer = setInterval(() => {
      const r = this.step();
      if (r.done) this.stopTimer();
    }, this.speedMs);
    this.emit();
    return true;
  }

  pause() {
    this.stopTimer();
    this.running = false;
    this.emit();
  }

  reset() {
    this.stopTimer();
    this.running = false;
    this.cursor = 0;
    this.emit();
  }

  finish() {
    if (!this.events.length) return;
    this.pause();
    while (this.cursor < this.events.length) this.step();
  }

  /** 游标落后于事件数时可以整体前移（速度调节后立即补上）。 */
  setSpeed(ms) {
    this.speedMs = ms;
    if (this.running) this.auto(ms);
  }

  stopTimer() {
    if (this.timer !== null && typeof clearInterval === 'function') {
      clearInterval(this.timer);
    }
    this.timer = null;
  }

  /** 取消执行：terminate 后下次调用会重建 Worker（Worker 内是同步执行，只能这样取消）。 */
  cancelRun() {
    this.stopTimer();
    this.running = false;
    const worker = this.worker;
    this.worker = null;
    worker?.terminate();
    for (const resolve of this.pending.values()) resolve({ status: 'cancelled', events: [], error: null });
    this.pending.clear();
    this.busy = false;
    this.emit();
  }

  clear() {
    this.events = [];
    this.result = null;
    this.cursor = 0;
    this.cancelRun();
  }

  /** React 卸载时调用：清定时器 + 终止 Worker + 不再回调。 */
  dispose() {
    this.disposed = true;
    this.stopTimer();
    this.running = false;
    const worker = this.worker;
    this.worker = null;
    worker?.terminate();
    for (const resolve of this.pending.values()) resolve({ status: 'cancelled', events: [], error: null });
    this.pending.clear();
    this.events = [];
    this.cursor = 0;
  }

  trace() {
    return buildTrace(this.events, this.cursor);
  }
}
