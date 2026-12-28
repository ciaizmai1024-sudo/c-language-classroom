/// <reference lib="webworker" />
// CodeWorld 预览 Worker：把源代码 + task inputs 交给共享教学解释器，回传事件或错误。
// Worker 内不访问网络/文件；宿主可以随时 terminate() 取消，无需等待执行结束。
// 协议与事件语义见 docs/codeworld-language.md。

import { analyze, runProgram } from '../../lib/codeworld/interpreter.mjs';
import type {
  AnalyzeResult,
  ExecError,
  ExecEvent,
  ExecLimits,
  ExecResult,
  ExecStatus,
  ExecErrorCode,
  ExecEventType,
  ScenarioActionInput,
  TaskInputs,
} from '../../lib/codeworld/interpreter.mjs';

export type PreviewLimits = ExecLimits;
export type PreviewInputs = TaskInputs;
export type PreviewScenarioAction = ScenarioActionInput;
export type PreviewError = ExecError;
export type PreviewEvent = ExecEvent;
export type PreviewResult = ExecResult;
export type PreviewStatus = ExecStatus;
export type PreviewErrorCode = ExecErrorCode;
export type PreviewEventType = ExecEventType;

export interface PreviewRequest {
  type: 'ping' | 'analyze' | 'preview';
  id?: string;
  source?: string;
  inputs?: PreviewInputs;
  limits?: PreviewLimits;
}

export type PreviewResponse =
  | { type: 'pong'; id?: string }
  | { type: 'analyzed'; id: string; result: AnalyzeResult }
  | { type: 'previewed'; id: string; result: PreviewResult }
  | { type: 'rejected'; id: string | null; error: PreviewError };

interface ShapeError extends Error {
  code?: PreviewErrorCode;
  line?: number;
  column?: number;
  offset?: number | null;
  toJSON?: () => PreviewError;
}

const ctx = globalThis as unknown as {
  postMessage?: (message: PreviewResponse) => void;
  onmessage?: ((event: MessageEvent) => void) | null;
  addEventListener?: (
    type: string,
    listener: (event: MessageEvent) => void,
  ) => void;
};

function toError(err: unknown): PreviewError {
  const e = err as ShapeError;
  if (
    e &&
    typeof e === 'object' &&
    typeof e.message === 'string' &&
    typeof e.toJSON === 'function'
  ) {
    return e.toJSON();
  }
  return {
    code: 'internal',
    message: `预览执行内部错误：${err instanceof Error ? err.message : String(err)}`,
    line: 0,
    column: 0,
    offset: null,
  };
}

function post(message: PreviewResponse) {
  ctx.postMessage?.(message);
}

function handle(event: MessageEvent) {
  const data = event.data as PreviewRequest | undefined;
  if (!data || typeof data !== 'object') {
    post({
      type: 'rejected',
      id: null,
      error: {
        code: 'static',
        message: 'Worker 收到的消息格式不正确',
        line: 0,
        column: 0,
        offset: null,
      },
    });
    return;
  }
  const id = typeof data.id === 'string' ? data.id : null;
  try {
    if (data.type === 'ping') {
      post({ type: 'pong', id: id ?? undefined });
      return;
    }
    if (id === null) {
      post({
        type: 'rejected',
        id: null,
        error: {
          code: 'static',
          message: '消息缺少 id，宿主无法对应结果',
          line: 0,
          column: 0,
          offset: null,
        },
      });
      return;
    }
    if (typeof data.source !== 'string') {
      post({
        type: 'rejected',
        id,
        error: {
          code: 'static',
          message: '缺少 source 源代码文本',
          line: 0,
          column: 0,
          offset: null,
        },
      });
      return;
    }
    if (data.type === 'analyze') {
      post({
        type: 'analyzed',
        id,
        result: analyze(data.source, { inputs: data.inputs }),
      });
      return;
    }
    if (data.type === 'preview') {
      post({
        type: 'previewed',
        id,
        result: runProgram(data.source, {
          inputs: data.inputs,
          limits: data.limits,
        }),
      });
      return;
    }
    post({
      type: 'rejected',
      id,
      error: {
        code: 'static',
        message: `未知的消息类型 "${String(data.type)}"`,
        line: 0,
        column: 0,
        offset: null,
      },
    });
  } catch (err) {
    post({ type: 'rejected', id, error: toError(err) });
  }
}

if (ctx.onmessage !== undefined) ctx.onmessage = handle;
else ctx.addEventListener?.('message', handle);
