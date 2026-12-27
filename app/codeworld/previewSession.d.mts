// app/codeworld/previewSession.mjs 的类型契约（运行时实现是 .mjs，方便 node 测试直接导入）。
import type {
  ExecError,
  ExecEvent,
  ExecLimits,
  ExecResult,
  ExecStatus,
  TaskInputs,
} from '../../lib/codeworld/interpreter.mjs';

export type PreviewFx =
  | 'eat'
  | 'happy'
  | 'train'
  | 'sleep'
  | 'idle'
  | 'walk';

export type PreviewOutcome =
  | ExecResult
  | { status: 'cancelled'; events: ExecEvent[]; error: null }
  | { status: 'rejected'; events: ExecEvent[]; error: { message: string; line: number } };

export interface SpeedOption {
  id: string;
  label: string;
  ms: number;
}

export declare const ACTION_FX: Record<string, PreviewFx>;
export declare const SPEEDS: readonly SpeedOption[];

export interface TraceAction {
  line: number;
  action?: string;
  args: number[];
  origin: 'program' | 'scenario';
  fx: PreviewFx;
}

export interface TraceCondition {
  line: number;
  source: string;
  value: number | null;
  result?: 'true' | 'false';
}

export interface TraceDeclaration {
  line: number;
  text: string;
  value: number | null;
}

export interface Trace {
  applied: number;
  total: number;
  activeLine: number;
  activeEvent: ExecEvent | null;
  doneLines: Set<number>;
  skipLines: Set<number>;
  skipRanges: { offset: number; end: number; line: number }[];
  depth: number;
  vars: Record<string, number>;
  scenarioVars: Record<string, number>;
  output: string;
  actions: TraceAction[];
  conditions: TraceCondition[];
  declarations: TraceDeclaration[];
  error: ExecError | null;
  finished: boolean;
}

export declare function buildTrace(events: ExecEvent[], cursor: number): Trace;

export interface PreviewState {
  applied: number;
  total: number;
  busy: boolean;
  running: boolean;
  finished: boolean;
  hasRun: boolean;
  status: ExecStatus | 'rejected' | null;
  error: ExecError | null;
}

export declare class PreviewSession {
  constructor(options: {
    createWorker: () => Worker;
    onState?: (state: PreviewState) => void;
    onAction?: (event: ExecEvent, speedMs: number) => void;
    onError?: (error: ExecError) => void;
  });
  events: ExecEvent[];
  result: ExecResult | null;
  cursor: number;
  busy: boolean;
  running: boolean;
  disposed: boolean;
  speedMs: number;
  load(source: string, inputs: TaskInputs, limits?: ExecLimits): Promise<PreviewOutcome>;
  step(): { done: boolean; event: ExecEvent | null };
  stepTo(type: string): void;
  auto(ms?: number): boolean;
  pause(): void;
  reset(): void;
  finish(): void;
  setSpeed(ms: number): void;
  cancelRun(): void;
  clear(): void;
  dispose(): void;
  trace(): Trace;
}
