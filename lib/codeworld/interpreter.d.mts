// lib/codeworld/interpreter.mjs 的类型声明（教学解释器对外契约）。
// 语言规范与事件语义见 docs/codeworld-language.md。

export type ExecStatus = 'ok' | 'static' | 'runtime' | 'limit';
export type ExecErrorCode =
  | 'syntax'
  | 'static'
  | 'runtime'
  | 'limit'
  | 'internal';
export type ExecEventType =
  | 'program_start'
  | 'program_end'
  | 'program_error'
  | 'block_enter'
  | 'block_exit'
  | 'condition'
  | 'branch'
  | 'skip'
  | 'declare'
  | 'assign'
  | 'action'
  | 'output'
  | 'return';

export interface ExecLimits {
  maxSourceChars?: number;
  maxTokens?: number;
  maxStatements?: number;
  maxDepth?: number;
  maxExprDepth?: number;
  maxSteps?: number;
  maxEvents?: number;
  maxOutputChars?: number;
  maxPrintCalls?: number;
  maxWallClockMs?: number;
  maxScenarioVars?: number;
  maxScenarioActions?: number;
  maxDeclPerFunction?: number;
}

export interface ScenarioActionInput {
  action: string;
  args?: number[];
}

export interface TaskInputs {
  /** 只读场景 int 变量：代码中可读，赋值会运行时报错。 */
  vars?: Record<string, number>;
  /** 游戏侧已发生的动作序列，原样回放为 origin:'scenario' 的 action 事件。 */
  actions?: Array<string | ScenarioActionInput>;
}

export interface ExecError {
  code: ExecErrorCode;
  message: string;
  line: number;
  column: number;
  offset: number | null;
}

export interface ExecEvent {
  seq: number;
  type: ExecEventType;
  line: number;
  column: number;
  offset: number | null;
  end: number | null;
  depth: number;
  text?: string;
  var?: string;
  value?: number | null;
  action?: string;
  args?: number[];
  origin?: 'program' | 'scenario';
  branch?: 'then' | 'elif' | 'else';
  taken?: boolean;
  reason?: string;
  result?: 'true' | 'false';
  source?: string;
  vars?: Record<string, number>;
  truncated?: boolean;
  implicit?: boolean;
  index?: number;
  language?: string;
  hasMainShell?: boolean;
  scenarioVars?: Record<string, number>;
  scenarioActions?: string[];
  steps?: number;
  error?: ExecError;
}

export interface ExecResult {
  ok: boolean;
  status: ExecStatus;
  language: string;
  events: ExecEvent[];
  output: string;
  vars: Record<string, number>;
  scenarioVars: Record<string, number>;
  scenarioActions: string[];
  steps: number;
  printCalls: number;
  elapsedMs: number;
  truncated: boolean;
  limits: Required<ExecLimits>;
  error: ExecError | null;
}

export interface AnalyzeResult {
  ok: boolean;
  language: string;
  statements: number;
  tokens: number;
  sourceChars: number;
  hasMainShell: boolean;
}

export interface RunOptions {
  inputs?: TaskInputs;
  limits?: ExecLimits;
}

export declare const LANGUAGE_ID: string;
export declare const LANGUAGE_VERSION: string;
export declare const DEFAULT_LIMITS: Required<ExecLimits>;
export declare const ACTIONS: Record<string, { arity: number }>;
export declare const INT_MIN: number;
export declare const INT_MAX: number;

export declare class CodeWorldError extends Error {
  code: ExecErrorCode;
  line: number;
  column: number;
  offset: number | null;
  toJSON(): ExecError;
}

export declare function analyze(
  source: string,
  options?: RunOptions,
): AnalyzeResult;
export declare function runProgram(
  source: string,
  options?: RunOptions,
): ExecResult;

declare const _default: typeof runProgram;
export default _default;
