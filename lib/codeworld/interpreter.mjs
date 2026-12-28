// CodeWorld 教学解释器：显式分词 + 递归下降 + AST 遍历执行。
// 不使用 eval / new Function / 正则回溯型外部依赖；不访问宿主文件、网络与进程。
// 语言子集、限制与事件契约见 docs/codeworld-language.md。

export const LANGUAGE_ID = 'codeworld-c-subset';
export const LANGUAGE_VERSION = '1';

/** 硬限制：任何一项超限都以 `limit` 错误终止，绝不放宽为“软警告”。 */
export const DEFAULT_LIMITS = Object.freeze({
  maxSourceChars: 6000,
  maxTokens: 4000,
  maxStatements: 400,
  maxDepth: 12,
  maxExprDepth: 32,
  maxSteps: 20000,
  maxEvents: 20000,
  maxOutputChars: 4000,
  maxPrintCalls: 400,
  maxWallClockMs: 2000,
  maxScenarioVars: 32,
  maxScenarioActions: 200,
  maxDeclPerFunction: 64,
});

/** 白名单游戏动作：arity = 参数个数；不在表内的调用一律静态拒绝。 */
export const ACTIONS = Object.freeze({
  feed: Object.freeze({ arity: 0 }),
  play: Object.freeze({ arity: 0 }),
  train: Object.freeze({ arity: 0 }),
  sleep: Object.freeze({ arity: 0 }),
  wake: Object.freeze({ arity: 0 }),
  cheer: Object.freeze({ arity: 0 }),
  clean: Object.freeze({ arity: 0 }),
  walk: Object.freeze({ arity: 1 }),
  turn: Object.freeze({ arity: 1 }),
});

export const INT_MIN = -2147483648;
export const INT_MAX = 2147483647;

const KEYWORDS = new Set([
  'int',
  'void',
  'if',
  'else',
  'return',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'char',
  'float',
  'double',
  'long',
  'short',
  'unsigned',
  'struct',
  'sizeof',
]);
const PUNCT = [
  '||',
  '&&',
  '==',
  '!=',
  '<=',
  '>=',
  '(',
  ')',
  '{',
  '}',
  ';',
  ':',
  ',',
  '=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '%',
  '!',
];

const UNSUPPORTED_HINT =
  '暂不支持该写法。当前只支持：int 声明与赋值、if / else if / else、switch / case / default / break、块 { }、return、printf("%d"/"%%")、白名单游戏动作';

/** 统一异常：中文说明 + 定位（line/column/offset）+ 分类 code。 */
export class CodeWorldError extends Error {
  constructor(
    message,
    { code = 'syntax', line = 0, column = 0, offset = null } = {},
  ) {
    super(message);
    this.name = 'CodeWorldError';
    this.code = code;
    this.line = line;
    this.column = column;
    this.offset = offset;
  }
  toJSON() {
    return {
      code: this.code,
      message: this.message,
      line: this.line,
      column: this.column,
      offset: this.offset,
    };
  }
}

function fail(message, at, code = 'syntax') {
  const pos = at ?? {};
  throw new CodeWorldError(`${message}（第 ${pos.line ?? 1} 行）`, {
    code,
    line: pos.line ?? 1,
    column: pos.column ?? 1,
    offset: pos.offset ?? null,
  });
}

function limitFail(message, at) {
  fail(message, at, 'limit');
}

// ---------------------------------------------------------------- 分词

function tokenize(source, limits) {
  if (typeof source !== 'string') fail('源代码必须是文本');
  if (source.length > limits.maxSourceChars) {
    limitFail(
      `源代码过长：${source.length} 字符，上限 ${limits.maxSourceChars} 字符`,
      null,
    );
  }
  if (source.includes('\u0000')) fail('源代码包含无法识别的字符');

  const tokens = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const push = (kind, value, start, end, ln, col) => {
    tokens.push({ kind, value, line: ln, column: col, offset: start, end });
    if (tokens.length > limits.maxTokens) {
      limitFail(`代码块过大：超过 ${limits.maxTokens} 个记号`, {
        line: ln,
        column: col,
        offset: start,
      });
    }
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === '\n') {
      i += 1;
      line += 1;
      lineStart = i;
      continue;
    }
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\r' ||
      ch === '\f' ||
      ch === '\v'
    ) {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      const startCol = i - lineStart + 1;
      const close = source.indexOf('*/', i + 2);
      if (close < 0)
        fail('块注释没有结束标记 */', {
          line: startLine,
          column: startCol,
          offset: i,
        });
      for (let k = i; k < close; k += 1) {
        if (source[k] === '\n') {
          line += 1;
          lineStart = k + 1;
        }
      }
      i = close + 2;
      continue;
    }
    const col = i - lineStart + 1;
    if (ch === '"') {
      const start = i;
      i += 1;
      let text = '';
      while (i < source.length && source[i] !== '"') {
        const c = source[i];
        if (c === '\n')
          fail('字符串中没有结束引号 "，且字符串不能跨行', {
            line,
            column: col,
            offset: start,
          });
        if (c === '\\') {
          const n = source[i + 1];
          const map = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"' };
          if (!(n in map)) {
            fail(`暂不支持转义写法 \\${n ?? ''}，只支持 \\n \\t \\r \\\\ \\"`, {
              line,
              column: i - lineStart + 1,
              offset: i,
            });
          }
          text += map[n];
          i += 2;
          continue;
        }
        text += c;
        i += 1;
      }
      if (i >= source.length)
        fail('字符串中没有结束引号 "', { line, column: col, offset: start });
      i += 1;
      push('string', text, start, i, line, col);
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const start = i;
      let digits = '';
      while (i < source.length && source[i] >= '0' && source[i] <= '9') {
        digits += source[i];
        i += 1;
      }
      if (
        i < source.length &&
        (source[i] === '.' || /[A-Za-z_]/.test(source[i]))
      ) {
        fail('只支持整数常量，暂不支持小数、后缀或带字母的数字写法', {
          line,
          column: col,
          offset: start,
        });
      }
      const value = Number(digits);
      if (!Number.isSafeInteger(value) || value > INT_MAX) {
        fail(`整数常量 ${digits} 超出 int 范围（不超过 ${INT_MAX}）`, {
          line,
          column: col,
          offset: start,
        });
      }
      push('int', value, start, i, line, col);
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      let name = '';
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) {
        name += source[i];
        i += 1;
      }
      const kind =
        name === 'printf' ? 'printf' : KEYWORDS.has(name) ? 'keyword' : 'ident';
      push(kind, name, start, i, line, col);
      continue;
    }
    const op = PUNCT.find((p) => source.startsWith(p, i));
    if (op) {
      push('punct', op, i, i + op.length, line, col);
      i += op.length;
      continue;
    }
    if (ch === "'")
      fail('暂不支持字符常量（单引号）', { line, column: col, offset: i });
    fail(`无法识别的字符 "${ch}"。${UNSUPPORTED_HINT}`, {
      line,
      column: col,
      offset: i,
    });
  }
  push(
    'eof',
    null,
    source.length,
    source.length,
    line,
    source.length - lineStart + 1,
  );
  return tokens;
}

// ---------------------------------------------------------------- Parser

class Parser {
  constructor(source, tokens, limits, scenarioNames) {
    this.source = source;
    this.tokens = tokens;
    this.limits = limits;
    this.pos = 0;
    this.statements = 0;
    this.depth = 0;
    this.scopes = [new Set(scenarioNames)];
    this.functionCount = 0;
    this.declCount = 0;
    this.switchDepth = 0;
  }

  peek(n = 0) {
    return this.tokens[this.pos + n];
  }
  at(kind, value) {
    const t = this.peek();
    return t.kind === kind && (value === undefined || t.value === value);
  }
  next() {
    return this.tokens[this.pos++];
  }
  pos_of(t) {
    return { line: t.line, column: t.column, offset: t.offset };
  }
  /** 上一条已消费记号的结束位置，即当前语句源码片段的末尾。 */
  prevEnd() {
    return this.tokens[this.pos - 1].end;
  }
  expect(kind, value, label) {
    if (!this.at(kind, value)) {
      const t = this.peek();
      fail(`需要 ${label}，但遇到 ${describe(t)}`, this.pos_of(t));
    }
    return this.next();
  }

  parseProgram() {
    // 教学模板可先声明游戏内置动作；声明不执行动作，也不允许重定义。
    if (this.at('keyword', 'void') && this.peek(1).value === 'feed') {
      this.next();
      this.next();
      this.expect('punct', '(', '(');
      this.expect('keyword', 'void', 'void（表示不接收参数）');
      this.expect('punct', ')', ')');
      this.expect('punct', ';', '函数声明末尾的分号 ;（feed 由游戏提供，不用写函数体）');
      const main = this.peek();
      if (!this.at('keyword', 'int') || this.peek(1).value !== 'main') {
        fail('void feed(void); 之后请写 int main(void) { ... }', this.pos_of(main));
      }
      return this.parseFunctionProgram();
    }
    const t = this.peek();
    const looksLikeFunction =
      t.kind === 'keyword' &&
      [
        'int',
        'void',
        'char',
        'long',
        'float',
        'double',
        'unsigned',
        'short',
        'struct',
      ].includes(t.value) &&
      this.peek(1).kind === 'ident' &&
      this.peek(2).kind === 'punct' &&
      this.peek(2).value === '(';
    if (looksLikeFunction) return this.parseFunctionProgram();
    if (
      t.kind === 'keyword' &&
      ['int', 'void', 'char', 'long'].includes(t.value) &&
      this.peek(1).kind === 'ident'
    ) {
      if (this.peek(1).value === 'main')
        fail(
          '函数写法不完整，main 应写成 int main(void) { ... }',
          this.pos_of(t),
        );
    }
    // 无函数壳：整段代码即 main 体（宿主统一补 return），不要求写 { }。
    const open = this.peek();
    this.pushScope();
    this.depth += 1;
    const list = [];
    while (!this.at('eof'))
      list.push(this.parseStatement({ shell: false, name: null }));
    this.popScope();
    this.depth -= 1;
    const body = {
      kind: 'block',
      body: list,
      shell: false,
      name: null,
      implicit: true,
      start: 0,
      end: this.source.length,
      line: open.line,
      column: open.column,
      depth: this.depth + 1,
    };
    return this.finishProgram(body, null);
  }

  parseFunctionProgram() {
    const kw = this.next();
    if (kw.value !== 'int') {
      fail(
        `暂不支持 ${kw.value} 定义函数，main 请写成 int main(void)`,
        this.pos_of(kw),
      );
    }
    const nameTok = this.expect('ident', undefined, '函数名');
    this.expect('punct', '(', '(');
    if (!this.at('punct', ')')) {
      if (!this.at('keyword', 'void')) {
        fail(
          '暂不支持带参数的函数，main 请写成 int main(void)',
          this.pos_of(this.peek()),
        );
      }
      this.next();
    }
    this.expect('punct', ')', ')');
    if (nameTok.value !== 'main') {
      fail(
        `暂不支持自定义函数 "${nameTok.value}()"，只允许 int main(void)`,
        this.pos_of(nameTok),
      );
    }
    this.functionCount += 1;
    const body = this.parseBlockBody({ shell: true, name: 'main' });
    if (!this.at('eof')) {
      const t = this.peek();
      if (t.kind === 'keyword' && (t.value === 'int' || t.value === 'void')) {
        fail(
          '一个程序里只允许一个 main 函数，暂不支持多个函数定义',
          this.pos_of(t),
        );
      }
      fail('int main(void) 之后不能再写内容', this.pos_of(t));
    }
    return this.finishProgram(body, nameTok);
  }

  finishProgram(body, nameTok) {
    body.name = nameTok ? 'main' : null;
    return {
      kind: 'program',
      version: `${LANGUAGE_ID}/${LANGUAGE_VERSION}`,
      body,
      statementCount: this.statements,
      tokenCount: this.tokens.length,
      sourceChars: this.source.length,
      start: 0,
      end: this.source.length,
      line: 1,
      column: 1,
      nameTok: nameTok
        ? { line: nameTok.line, column: nameTok.column, offset: nameTok.offset }
        : null,
    };
  }

  parseBlockBody(meta) {
    const open = this.expect('punct', '{', '语句块开始的 {');
    this.pushScope();
    this.depth += 1;
    if (this.depth > this.limits.maxDepth) {
      limitFail(
        `嵌套层数过多，上限 ${this.limits.maxDepth} 层`,
        this.pos_of(open),
      );
    }
    const savedDecl = this.declCount;
    const list = [];
    while (!this.at('punct', '}')) {
      if (this.at('eof')) fail('语句块缺少结束标记 }', this.pos_of(open));
      list.push(this.parseStatement(meta));
    }
    const close = this.expect('punct', '}', '}');
    this.popScope();
    this.depth -= 1;
    this.declCount = savedDecl;
    return {
      kind: 'block',
      body: list,
      shell: meta.shell,
      name: null,
      start: open.offset,
      end: close.end,
      line: open.line,
      column: open.column,
      depth: this.depth + 1,
    };
  }

  pushScope() {
    this.scopes.push(new Set(this.scopes[this.scopes.length - 1]));
  }
  popScope() {
    this.scopes.pop();
  }
  isDeclared(name) {
    return this.scopes[this.scopes.length - 1].has(name);
  }
  declare(name, at) {
    if (this.isDeclared(name)) fail(`变量 "${name}" 已声明，不能重复声明`, at);
    if (this.declCount >= this.limits.maxDeclPerFunction) {
      limitFail(
        `单个函数中最多声明 ${this.limits.maxDeclPerFunction} 个变量`,
        at,
      );
    }
    this.scopes[this.scopes.length - 1].add(name);
  }

  countStatement(at) {
    this.statements += 1;
    if (this.statements > this.limits.maxStatements) {
      limitFail(`语句数量过多，上限 ${this.limits.maxStatements} 句`, at);
    }
  }

  parseStatement(meta) {
    const t = this.peek();
    if (t.kind === 'punct' && t.value === ';') {
      this.countStatement(this.pos_of(t));
      const semi = this.next();
      return {
        kind: 'empty',
        start: semi.offset,
        end: semi.end,
        line: semi.line,
        column: semi.column,
      };
    }
    if (t.kind === 'punct' && t.value === '{')
      return this.parseBlockStatement(meta);
    if (t.kind === 'keyword' && t.value === 'if') return this.parseIf(meta);
    if (t.kind === 'keyword' && t.value === 'switch')
      return this.parseSwitch(meta);
    if (t.kind === 'keyword' && t.value === 'return')
      return this.parseReturn(meta);
    if (
      t.kind === 'keyword' &&
      (t.value === 'for' || t.value === 'while' || t.value === 'do')
    ) {
      fail(
        `暂不支持 ${t.value} 循环。当前只支持顺序结构、if / else 与 switch / case`,
        this.pos_of(t),
      );
    }
    if (t.kind === 'keyword' && (t.value === 'case' || t.value === 'default')) {
      fail('case / default 必须写在 switch 的 { } 里面', this.pos_of(t));
    }
    if (t.kind === 'keyword' && t.value === 'break') {
      if (this.switchDepth <= 0)
        fail('break 只能写在 switch 的 { } 里面', this.pos_of(t));
      const kw = this.next();
      this.expect('punct', ';', 'break 结束的 ;');
      this.countStatement(this.pos_of(kw));
      return {
        kind: 'break',
        start: kw.offset,
        end: this.prevEnd(),
        line: kw.line,
        column: kw.column,
      };
    }
    if (t.kind === 'keyword' && t.value === 'continue') {
      fail('暂不支持 continue（当前没有循环可用）', this.pos_of(t));
    }
    if (
      t.kind === 'ident' &&
      (t.value === 'scanf' || t.value === 'puts' || t.value === 'getchar')
    ) {
      fail(
        `暂不支持 ${t.value}()。输入由 task inputs 的场景变量提供`,
        this.pos_of(t),
      );
    }
    if (t.kind === 'keyword' && t.value === 'else')
      fail('else 必须紧跟在 if 语句之后', this.pos_of(t));
    if (t.kind === 'keyword' && t.value === 'void')
      fail('暂不支持 void 写法', this.pos_of(t));
    if (t.kind === 'keyword' && t.value === 'int')
      return this.parseDeclaration(meta);
    if (t.kind === 'keyword') fail(UNSUPPORTED_HINT, this.pos_of(t));
    if (t.kind === 'printf') return this.parsePrintf(meta);
    if (t.kind === 'ident') {
      const n2 = this.peek(1);
      if (n2.kind === 'punct' && n2.value === '=')
        return this.parseAssignment(meta);
      if (n2.kind === 'punct' && n2.value === '(')
        return this.parseAction(meta);
      fail(
        `写法不完整：不能只写变量名 "${t.value}"，请写成 ${t.value} = 表达式; 或调用白名单动作`,
        this.pos_of(t),
      );
    }
    fail(UNSUPPORTED_HINT, this.pos_of(t));
  }

  parseBlockStatement(meta) {
    // 块本身不是一条语句，其中的语句逐条计数（避免重复计数）。
    return this.parseBlockBody({ shell: false, name: meta?.name ?? null });
  }

  parseDeclaration(meta) {
    const kw = this.expect('keyword', 'int', 'int');
    this.declCount += 1;
    const declarators = [];
    for (;;) {
      const idTok = this.peek();
      if (idTok.kind !== 'ident')
        fail('int 后面需要变量名', this.pos_of(idTok));
      if (['printf', 'main'].includes(idTok.value))
        fail(`不能把 "${idTok.value}" 用作变量名`, this.pos_of(idTok));
      this.next();
      this.declare(idTok.value, this.pos_of(idTok));
      let init = null;
      if (this.at('punct', '=')) {
        this.next();
        init = this.parseExpr(0, {
          line: idTok.line,
          column: idTok.column,
          offset: idTok.offset,
        });
      } else {
        fail(
          `int ${idTok.value} 没有初始值。教学子集要求声明时赋值，例如 int ${idTok.value} = 0;`,
          this.pos_of(idTok),
        );
      }
      declarators.push({
        name: idTok.value,
        init,
        line: idTok.line,
        column: idTok.column,
        offset: idTok.offset,
      });
      if (this.at('punct', ',')) {
        this.next();
        this.declCount += 1;
        continue;
      }
      break;
    }
    this.expect('punct', ';', '声明结束的 ;');
    void meta;
    this.countStatement({
      line: kw.line,
      column: kw.column,
      offset: kw.offset,
    });
    return {
      kind: 'decl',
      declarators,
      start: kw.offset,
      end: this.prevEnd(),
      line: kw.line,
      column: kw.column,
    };
  }

  parseAssignment(meta) {
    const idTok = this.expect('ident', undefined, '变量名');
    void meta;
    const at = this.pos_of(idTok);
    if (!this.isDeclared(idTok.value))
      fail(`变量 "${idTok.value}" 没有声明，先写 int ${idTok.value} = 0;`, at);
    this.expect('punct', '=', '=');
    const value = this.parseExpr(0, at);
    this.expect('punct', ';', '赋值结束的 ;');
    this.countStatement(at);
    return {
      kind: 'assign',
      name: idTok.value,
      value,
      start: idTok.offset,
      end: this.prevEnd(),
      line: idTok.line,
      column: idTok.column,
    };
  }

  parseAction(meta) {
    const idTok = this.expect('ident', undefined, '动作名');
    void meta;
    const at = this.pos_of(idTok);
    const spec = ACTIONS[idTok.value];
    if (!spec) {
      const known = Object.keys(ACTIONS).join(' / ');
      const hint = /^(scan|scanf|print|puts|put|move|run)$/i.test(idTok.value)
        ? `（教学子集里没有 ${idTok.value}，可用动作：${known}）`
        : `（白名单动作只有：${known}）`;
      fail(`不能调用 "${idTok.value}()"${hint}`, at);
    }
    this.expect('punct', '(', '(');
    const args = [];
    if (!this.at('punct', ')')) {
      for (;;) {
        if (spec.arity === 0)
          fail(`动作 ${idTok.value}() 不接受参数`, this.pos_of(this.peek()));
        args.push(this.parseExpr(0, at));
        if (this.at('punct', ',')) {
          this.next();
          continue;
        }
        break;
      }
    }
    this.expect('punct', ')', ')');
    if (args.length !== spec.arity) {
      fail(
        `动作 ${idTok.value}() 需要 ${spec.arity} 个参数，实际 ${args.length} 个`,
        at,
      );
    }
    this.expect('punct', ';', '动作调用结束的 ;');
    this.countStatement(at);
    return {
      kind: 'action',
      action: idTok.value,
      args,
      start: idTok.offset,
      end: this.prevEnd(),
      line: idTok.line,
      column: idTok.column,
    };
  }

  parsePrintf(meta) {
    const kw = this.expect('printf', undefined, 'printf');
    void meta;
    const at = this.pos_of(kw);
    this.expect('punct', '(', '(');
    const fmtTok = this.peek();
    if (fmtTok.kind !== 'string')
      fail(
        'printf 的第一个参数必须是字符串常量，例如 printf("步数 %d\\n", steps);',
        this.pos_of(fmtTok),
      );
    this.next();
    const fmt = parseFormat(fmtTok.value, at);
    const args = [];
    while (this.at('punct', ',')) {
      this.next();
      args.push(this.parseExpr(0, at));
    }
    this.expect('punct', ')', ')');
    this.expect('punct', ';', 'printf 调用结束的 ;');
    if (args.length !== fmt.slots) {
      fail(
        `printf 格式里有 ${fmt.slots} 个 %d，但提供了 ${args.length} 个参数`,
        at,
      );
    }
    this.countStatement(at);
    return {
      kind: 'print',
      format: fmt.parts,
      rawFormat: fmtTok.value,
      args,
      start: kw.offset,
      end: this.prevEnd(),
      line: kw.line,
      column: kw.column,
    };
  }

  parseIf(meta) {
    const kw = this.expect('keyword', 'if', 'if');
    this.expect('punct', '(', '(');
    const cond = this.parseExpr(0, this.pos_of(kw));
    this.expect('punct', ')', ')');
    const consequent = this.parseBranch(meta);
    let elif = null;
    let alternate = null;
    if (this.at('keyword', 'else')) {
      const elseTok = this.next();
      if (this.at('keyword', 'if')) {
        elif = this.parseIf(meta);
        elif.elseOffset = elseTok.offset;
      } else {
        alternate = this.parseBranch(meta);
        // line/column 指向 else，start/end 仍指向分支本身的源码范围。
        alternate.line = elseTok.line;
        alternate.column = elseTok.column;
        alternate.elseLine = elseTok.line;
      }
    }
    void meta;
    this.countStatement(this.pos_of(kw));
    return {
      kind: 'if',
      condition: cond,
      consequent,
      elif,
      alternate,
      start: kw.offset,
      end: elif ? elif.end : alternate ? alternate.end : consequent.end,
      line: kw.line,
      column: kw.column,
    };
  }

  parseBranch(meta) {
    if (this.at('punct', '{')) {
      const block = this.parseBlockStatement(meta);
      return block;
    }
    const t = this.peek();
    if (t.kind === 'keyword' && t.value === 'int')
      fail(
        'if / else 分支里只允许一条语句，复合语句请用 { } 包住',
        this.pos_of(t),
      );
    const stmt = this.parseStatement(meta);
    return {
      kind: 'branch',
      body: [stmt],
      start: stmt.start,
      end: stmt.end,
      line: stmt.line,
      column: stmt.column,
    };
  }

  parseSwitch(meta) {
    const kw = this.expect('keyword', 'switch', 'switch');
    const at = this.pos_of(kw);
    this.expect('punct', '(', '(');
    const discriminant = this.parseExpr(0, at);
    this.expect('punct', ')', ')');
    const open = this.expect('punct', '{', 'switch 语句块开始的 {');
    this.pushScope();
    this.depth += 1;
    if (this.depth > this.limits.maxDepth) {
      limitFail(
        `嵌套层数过多，上限 ${this.limits.maxDepth} 层`,
        this.pos_of(open),
      );
    }
    this.switchDepth += 1;
    const savedDecl = this.declCount;
    const cases = [];
    const seenValues = new Set();
    let hasDefault = false;
    while (!this.at('punct', '}')) {
      if (this.at('eof')) fail('switch 语句缺少结束标记 }', this.pos_of(open));
      if (this.at('keyword', 'case')) {
        const ct = this.next();
        const val = this.parseSwitchCaseValue();
        if (seenValues.has(val))
          fail(`重复的 case 常量 ${val}`, this.pos_of(ct));
        seenValues.add(val);
        this.expect('punct', ':', 'case 常量后面的冒号 :');
        const body = [];
        while (
          !this.at('keyword', 'case') &&
          !this.at('keyword', 'default') &&
          !this.at('punct', '}')
        ) {
          if (this.at('eof'))
            fail('switch 语句缺少结束标记 }', this.pos_of(open));
          if (this.at('keyword', 'int'))
            fail(
              '在 case 里声明变量请用 { } 包起来，例如 case 1: { int x = 1; }',
              this.pos_of(this.peek()),
            );
          body.push(this.parseStatement(meta));
        }
        cases.push({
          kind: 'case',
          value: val,
          body,
          start: ct.offset,
          end: this.prevEnd(),
          line: ct.line,
          column: ct.column,
        });
      } else if (this.at('keyword', 'default')) {
        const dt = this.next();
        if (hasDefault)
          fail('一个 switch 里只能有一个 default 分支', this.pos_of(dt));
        hasDefault = true;
        this.expect('punct', ':', 'default 后面的冒号 :');
        const body = [];
        while (
          !this.at('keyword', 'case') &&
          !this.at('keyword', 'default') &&
          !this.at('punct', '}')
        ) {
          if (this.at('eof'))
            fail('switch 语句缺少结束标记 }', this.pos_of(open));
          if (this.at('keyword', 'int'))
            fail(
              '在 default 里声明变量请用 { } 包起来，例如 default: { int x = 1; }',
              this.pos_of(this.peek()),
            );
          body.push(this.parseStatement(meta));
        }
        cases.push({
          kind: 'default',
          value: null,
          body,
          start: dt.offset,
          end: this.prevEnd(),
          line: dt.line,
          column: dt.column,
        });
      } else {
        fail(
          'switch 的 { } 里要先写 case 常量: 或 default:',
          this.pos_of(this.peek()),
        );
      }
    }
    const close = this.expect('punct', '}', '}');
    this.switchDepth -= 1;
    this.popScope();
    this.depth -= 1;
    this.declCount = savedDecl;
    this.countStatement(at);
    return {
      kind: 'switch',
      discriminant,
      cases,
      start: kw.offset,
      end: close.end,
      line: kw.line,
      column: kw.column,
    };
  }

  parseSwitchCaseValue() {
    let sign = 1;
    const t = this.peek();
    if (t.kind === 'punct' && (t.value === '-' || t.value === '+')) {
      sign = t.value === '-' ? -1 : 1;
      this.next();
    }
    const num = this.peek();
    if (num.kind !== 'int') {
      fail(
        'case 后面必须是整数常量（如 case 1: 或 case -1:），不能写变量或表达式',
        this.pos_of(num),
      );
    }
    this.next();
    const val = sign * num.value;
    if (!Number.isSafeInteger(val) || val < INT_MIN || val > INT_MAX) {
      fail(`case 常量 ${val} 超出 int 范围`, this.pos_of(num));
    }
    return val;
  }

  parseReturn() {
    const kw = this.expect('keyword', 'return', 'return');
    const at = this.pos_of(kw);
    let value = null;
    if (!this.at('punct', ';')) value = this.parseExpr(0, at);
    this.expect('punct', ';', 'return 结束的 ;');
    this.countStatement(at);
    return {
      kind: 'return',
      value,
      start: kw.offset,
      end: this.prevEnd(),
      line: kw.line,
      column: kw.column,
    };
  }

  // 表达式：短路求值优先级自低到高。
  parseExpr(prec, at) {
    this.exprDepth = (this.exprDepth ?? 0) + 1;
    if (this.exprDepth > this.limits.maxExprDepth) {
      limitFail(`表达式过于复杂，上限 ${this.limits.maxExprDepth} 层嵌套`, at);
    }
    try {
      return this.parseExprInner(prec, at);
    } finally {
      this.exprDepth -= 1;
    }
  }

  parseExprInner(prec, at) {
    let left = this.parseUnary(at);
    for (;;) {
      const t = this.peek();
      if (t.kind !== 'punct') break;
      const p = BIN_PREC[t.value];
      if (p === undefined || p <= prec) break;
      this.next();
      const right = this.parseExpr(p, at);
      left = {
        kind: t.value === '&&' || t.value === '||' ? 'logical' : 'binary',
        op: t.value,
        left,
        right,
        start: left.start,
        end: right.end,
        line: t.line,
        column: t.column,
      };
    }
    return left;
  }

  parseUnary(at) {
    const t = this.peek();
    if (
      t.kind === 'punct' &&
      (t.value === '!' || t.value === '-' || t.value === '+')
    ) {
      this.next();
      const operand = this.parseExpr(BIN_PREC['*'], at);
      return {
        kind: 'unary',
        op: t.value,
        operand,
        start: t.offset,
        end: operand.end,
        line: t.line,
        column: t.column,
      };
    }
    if (t.kind === 'punct' && t.value === '(') {
      this.next();
      const inner = this.parseExpr(0, at);
      this.expect('punct', ')', ')');
      return { ...inner, parenthesized: true };
    }
    if (t.kind === 'int') {
      this.next();
      return {
        kind: 'literal',
        value: t.value,
        start: t.offset,
        end: t.end,
        line: t.line,
        column: t.column,
      };
    }
    if (t.kind === 'ident') {
      this.next();
      if (!this.isDeclared(t.value)) {
        fail(
          `变量 "${t.value}" 没有声明。请先声明，或确认它是场景变量`,
          this.pos_of(t),
        );
      }
      return {
        kind: 'name',
        name: t.value,
        start: t.offset,
        end: t.end,
        line: t.line,
        column: t.column,
      };
    }
    if (t.kind === 'string') fail('printf 之外不能使用字符串', this.pos_of(t));
    if (t.kind === 'keyword' && (t.value === 'for' || t.value === 'while'))
      fail(`暂不支持 ${t.value} 循环`, this.pos_of(t));
    if (t.kind === 'keyword') fail(UNSUPPORTED_HINT, this.pos_of(t));
    if (t.kind === 'punct' && t.value === '&')
      fail('暂不支持取地址 &；scanf 不在教学子集内', this.pos_of(t));
    fail(
      `写法不完整，遇到 ${describe(t)}。${UNSUPPORTED_HINT}`,
      this.pos_of(t),
    );
  }
}

const BIN_PREC = Object.freeze({
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '>': 4,
  '<=': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
});

function describe(tok) {
  if (tok.kind === 'eof') return '代码结束';
  if (tok.kind === 'string') return '字符串';
  if (tok.kind === 'int') return `整数 ${tok.value}`;
  return `"${tok.value}"`;
}

function parseFormat(raw, at) {
  const parts = [];
  let slots = 0;
  let buf = '';
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (c !== '%') {
      buf += c;
      continue;
    }
    const n = raw[i + 1];
    if (n === '%') {
      buf += '%';
      i += 1;
      continue;
    }
    if (n === 'd') {
      parts.push({ literal: buf });
      buf = '';
      parts.push({ slot: true });
      slots += 1;
      i += 1;
      continue;
    }
    fail(`printf 格式只支持 %d 和 %%，遇到 %${n ?? ''}。要输出百分号请写 %%`, {
      line: at.line,
      column: at.column + i,
      offset: at.offset,
    });
  }
  parts.push({ literal: buf });
  return { parts, slots };
}

// ---------------------------------------------------------------- 运行

/** 语法与静态检查：不执行任何动作。返回统计信息，出错抛 CodeWorldError。 */
export function analyze(source, options = {}) {
  const limits = mergeLimits(options.limits);
  const scenario = normalizeInputs(options.inputs, limits);
  const tokens = tokenize(source, limits);
  const parser = new Parser(source, tokens, limits, scenario.varNames);
  const program = parser.parseProgram();
  return {
    ok: true,
    language: `${LANGUAGE_ID}/${LANGUAGE_VERSION}`,
    statements: program.statementCount,
    tokens: program.tokenCount,
    sourceChars: program.sourceChars,
    hasMainShell: Boolean(program.body.name),
  };
}

/**
 * 执行预览。永不抛异常（除宿主限制本身写错），返回：
 * { ok, status, events, output, vars, scenario, steps, elapsedMs, error }
 * status: 'ok' | 'static' | 'runtime' | 'limit'
 */
export function runProgram(source, options = {}) {
  const limits = mergeLimits(options.limits);
  const started = Date.now();
  const events = [];
  let output = '';
  let printCalls = 0;
  let steps = 0;
  const rt = { depth: 1, stopped: false, breaking: false };
  let scenario = { vars: {}, varNames: [], actions: [] };

  const emit = (type, node, extra = {}) => {
    if (events.length >= limits.maxEvents) {
      limitFail(`事件数量过多，上限 ${limits.maxEvents} 条`, node);
    }
    const ev = {
      seq: events.length,
      type,
      line: node?.line ?? 0,
      column: node?.column ?? 0,
      offset: node?.start ?? null,
      end: node?.end ?? null,
      depth: rt.depth,
      ...extra,
    };
    if (Object.prototype.hasOwnProperty.call(ev, 'vars'))
      ev.vars = snapshot(rt.scopes);
    events.push(ev);
    return ev;
  };

  const tick = (node) => {
    steps += 1;
    if (steps > limits.maxSteps) {
      limitFail(
        `执行步数过多，上限 ${limits.maxSteps} 步（可能存在过长重复执行或逻辑错误）`,
        node,
      );
    }
    if (steps % 64 === 0 && Date.now() - started > limits.maxWallClockMs) {
      limitFail(`执行超时，超过 ${limits.maxWallClockMs} 毫秒墙钟限制`, node);
    }
  };

  const write = (text, node) => {
    if (text.length === 0) return;
    if (output.length + text.length > limits.maxOutputChars) {
      const room = Math.max(0, limits.maxOutputChars - output.length);
      output += text.slice(0, room);
      emit('output', node, { text: text.slice(0, room), truncated: true });
      limitFail(`输出过长，上限 ${limits.maxOutputChars} 字符`, node);
    }
    output += text;
  };

  try {
    scenario = normalizeInputs(options.inputs, limits);
    const tokens = tokenize(source, limits);
    const parser = new Parser(source, tokens, limits, scenario.varNames);
    const program = parser.parseProgram();

    rt.scopes = [new Map()];
    for (const [name, value] of Object.entries(scenario.vars)) {
      rt.scopes[0].set(name, { value, scenario: true });
    }

    emit(
      'program_start',
      {
        line: program.nameTok?.line ?? 1,
        column: 1,
        start: 0,
        end: program.sourceChars,
      },
      {
        language: `${LANGUAGE_ID}/${LANGUAGE_VERSION}`,
        hasMainShell: Boolean(program.body.name),
        scenarioVars: scenario.vars,
        scenarioActions: scenario.actions.map((a) => a.action),
      },
    );

    for (const item of scenario.actions) {
      emit(
        'action',
        { line: 0, column: 0, start: null, end: null },
        {
          action: item.action,
          args: item.args,
          origin: 'scenario',
          index: item.index,
        },
      );
    }

    execList(
      program.body.body,
      { tick, emit, write, rt, limits },
      program.body,
    );

    if (!rt.stopped)
      emit('return', program.body, { value: null, implicit: true, vars: true });
    emit(
      'program_end',
      { line: 1, column: 1, start: 0, end: program.sourceChars },
      { vars: snapshot(rt.scopes), steps },
    );
    return finish('ok', null);
  } catch (err) {
    const e = err instanceof CodeWorldError ? err : unexpected(err);
    events.push({
      seq: events.length,
      type: 'program_error',
      line: e.line,
      column: e.column,
      offset: e.offset,
      end: null,
      depth: rt.depth,
      error: e.toJSON(),
    });
    return finish(
      e.code === 'limit'
        ? 'limit'
        : e.code === 'runtime'
          ? 'runtime'
          : 'static',
      e,
    );
  }

  function finish(status, error) {
    return {
      ok: status === 'ok',
      status,
      language: `${LANGUAGE_ID}/${LANGUAGE_VERSION}`,
      events,
      output,
      vars: snapshot(rt.scopes ?? [new Map()]),
      scenarioVars: scenario.vars,
      scenarioActions: scenario.actions.map((a) => a.action),
      steps,
      printCalls,
      elapsedMs: Date.now() - started,
      limits,
      truncated: events.some((e) => e.truncated),
      error: error ? error.toJSON() : null,
    };
  }

  function snapshot(scopes) {
    const out = {};
    for (const scope of scopes ?? []) {
      for (const [name, cell] of scope) out[name] = cell.value;
    }
    return out;
  }

  function unexpected(err) {
    const e = new CodeWorldError(
      `解释器内部错误：${err?.message ?? String(err)}`,
      { code: 'internal' },
    );
    return e;
  }

  function execList(list, api, node) {
    void node;
    for (const stmt of list) exec(stmt, api);
  }

  function exec(node, api) {
    if (rt.stopped || rt.breaking) return;
    tick(node);
    switch (node.kind) {
      case 'empty':
        return;
      case 'block':
        return execBlock(node, api);
      case 'decl':
        return execDecl(node, api);
      case 'assign':
        return execAssign(node, api);
      case 'if':
        return execIf(node, api);
      case 'switch':
        return execSwitch(node, api);
      case 'break':
        api.emit('branch', node, { branch: 'break', taken: true });
        rt.breaking = true;
        return;
      case 'action':
        return execAction(node, api);
      case 'print':
        return execPrint(node, api);
      case 'return':
        return execReturn(node, api);
      default:
        fail(`暂不支持的语句类型 ${node.kind}`, node, 'internal');
    }
  }

  function pushScope() {
    rt.scopes.push(new Map());
  }
  function popScope() {
    rt.scopes.pop();
  }
  function lookup(name) {
    for (let i = rt.scopes.length - 1; i >= 0; i -= 1) {
      const cell = rt.scopes[i].get(name);
      if (cell) return cell;
    }
    return null;
  }

  function execBlock(node, api) {
    pushScope();
    rt.depth += 1;
    api.emit('block_enter', node, {});
    try {
      for (const stmt of node.body) exec(stmt, api);
    } finally {
      api.emit('block_exit', node, { vars: snapshot(rt.scopes) });
      rt.depth -= 1;
      popScope();
    }
  }

  function execDecl(node, api) {
    for (const d of node.declarators) {
      const value = evalExpr(d.init, api);
      rt.scopes[rt.scopes.length - 1].set(d.name, { value, scenario: false });
      api.emit('declare', node, {
        var: d.name,
        value,
        source: text(node, source),
        vars: true,
      });
    }
  }

  function execAssign(node, api) {
    const cell = lookup(node.name);
    if (!cell) fail(`变量 "${node.name}" 没有声明`, node, 'runtime');
    if (cell.scenario)
      fail(`场景变量 "${node.name}" 是只读的，不能赋值`, node, 'runtime');
    const value = evalExpr(node.value, api);
    cell.value = value;
    api.emit('assign', node, {
      var: node.name,
      value,
      source: text(node, source),
      vars: true,
    });
  }

  function execIf(node, api) {
    const value = evalExpr(node.condition, api);
    const taken = value !== 0;
    const condText = text(node.condition, source);
    api.emit('condition', node, {
      source: condText,
      value,
      result: taken ? 'true' : 'false',
      vars: true,
    });
    if (taken) {
      api.emit('branch', node.consequent, { branch: 'then', taken: true });
      execBranch(node.consequent, api);
    } else {
      api.emit('branch', node.consequent, { branch: 'then', taken: false });
      api.emit('skip', node.consequent, {
        branch: 'then',
        reason: 'condition false',
      });
      if (node.elif) {
        api.emit('branch', node.elif, { branch: 'elif', taken: true });
        exec(node.elif, api);
      } else if (node.alternate) {
        api.emit('branch', node.alternate, { branch: 'else', taken: true });
        execBranch(node.alternate, api);
      } else {
        api.emit('skip', node, { branch: 'else', reason: 'no else branch' });
      }
    }
  }

  function execBranch(branch, api) {
    if (branch.kind === 'branch') {
      for (const stmt of branch.body) exec(stmt, api);
      return;
    }
    exec(branch, api);
  }

  function execSwitch(node, api) {
    const value = evalExpr(node.discriminant, api);
    if (rt.stopped) return;
    let matchIndex = node.cases.findIndex(
      (c) => c.kind === 'case' && c.value === value,
    );
    if (matchIndex < 0)
      matchIndex = node.cases.findIndex((c) => c.kind === 'default');
    const matched = matchIndex >= 0 ? node.cases[matchIndex] : null;
    api.emit('condition', node, {
      source: text(node.discriminant, source),
      value,
      result: matched
        ? matched.kind === 'default'
          ? 'default'
          : `case ${matched.value}`
        : 'unmatched',
      vars: true,
    });
    if (matchIndex < 0) {
      api.emit('skip', node, { branch: 'switch', reason: 'no matching case' });
      return;
    }
    pushScope();
    rt.depth += 1;
    api.emit('block_enter', node, {});
    try {
      for (let i = 0; i < matchIndex; i += 1) {
        const c = node.cases[i];
        api.emit('skip', c, {
          branch: c.kind === 'default' ? 'default' : `case ${c.value}`,
          reason: 'case not matched',
        });
      }
      for (let i = matchIndex; i < node.cases.length; i += 1) {
        if (rt.stopped || rt.breaking) {
          for (let j = i; j < node.cases.length; j += 1) {
            const c = node.cases[j];
            api.emit('skip', c, {
              branch: c.kind === 'default' ? 'default' : `case ${c.value}`,
              reason: rt.breaking ? 'after break' : 'after return',
            });
          }
          break;
        }
        const c = node.cases[i];
        api.emit('branch', c, {
          branch: c.kind === 'default' ? 'default' : `case ${c.value}`,
          taken: true,
          fallthrough: i > matchIndex,
        });
        for (const stmt of c.body) {
          exec(stmt, api);
          if (rt.stopped || rt.breaking) break;
        }
      }
    } finally {
      rt.breaking = false;
      api.emit('block_exit', node, { vars: snapshot(rt.scopes) });
      rt.depth -= 1;
      popScope();
    }
  }

  function execAction(node, api) {
    const args = node.args.map((a) => evalExpr(a, api));
    api.emit('action', node, {
      action: node.action,
      args,
      origin: 'program',
      source: text(node, source),
      vars: true,
    });
  }

  function execPrint(node, api) {
    printCalls += 1;
    if (printCalls > limits.maxPrintCalls) {
      limitFail(`printf 调用次数过多，上限 ${limits.maxPrintCalls} 次`, node);
    }
    let out = '';
    let slot = 0;
    for (const part of node.format) {
      if (part.slot) {
        const value = evalExpr(node.args[slot], api);
        slot += 1;
        out += String(value);
        continue;
      }
      out += part.literal;
    }
    write(out, node);
    api.emit('output', node, { text: out, vars: true });
  }

  function execReturn(node, api) {
    const value = node.value ? evalExpr(node.value, api) : null;
    api.emit('return', node, { value, implicit: false, vars: true });
    rt.stopped = true;
  }

  function evalExpr(node, api) {
    if (rt.stopped) return 0;
    tick(node);
    switch (node.kind) {
      case 'literal':
        return node.value;
      case 'name': {
        const cell = lookup(node.name);
        if (!cell) fail(`变量 "${node.name}" 没有声明`, node, 'runtime');
        return cell.value;
      }
      case 'unary': {
        const v = evalExpr(node.operand, api);
        if (node.op === '!') return v === 0 ? 1 : 0;
        if (node.op === '+') return checkInt(v, node);
        return checkInt(-v, node);
      }
      case 'logical': {
        const l = evalExpr(node.left, api);
        const lTrue = l !== 0;
        if (node.op === '&&' && !lTrue) return 0;
        if (node.op === '||' && lTrue) return 1;
        const r = evalExpr(node.right, api);
        return r !== 0 ? 1 : 0;
      }
      case 'binary':
        return evalBinary(node, api);
      default:
        fail(`暂不支持的表达式类型 ${node.kind}`, node, 'internal');
    }
  }

  function evalBinary(node, api) {
    const a = evalExpr(node.left, api);
    const b = evalExpr(node.right, api);
    switch (node.op) {
      case '+':
        return checkInt(a + b, node);
      case '-':
        return checkInt(a - b, node);
      case '*':
        return checkInt(a * b, node);
      case '/': {
        if (b === 0) fail('除数为 0（整数除法不允许）', node, 'runtime');
        return checkInt(Math.trunc(a / b), node);
      }
      case '%': {
        if (b === 0) fail('取余数的除数是 0（不允许）', node, 'runtime');
        return checkInt(a % b, node);
      }
      case '<':
        return a < b ? 1 : 0;
      case '>':
        return a > b ? 1 : 0;
      case '<=':
        return a <= b ? 1 : 0;
      case '>=':
        return a >= b ? 1 : 0;
      case '==':
        return a === b ? 1 : 0;
      case '!=':
        return a !== b ? 1 : 0;
      default:
        fail(`暂不支持运算符 ${node.op}`, node, 'internal');
    }
  }

  function checkInt(value, node) {
    if (!Number.isSafeInteger(value) || value < INT_MIN || value > INT_MAX) {
      fail(
        `整数运算结果 ${value} 超出 int 范围（${INT_MIN} ~ ${INT_MAX}），已停止执行`,
        node,
        'runtime',
      );
    }
    return value;
  }
}

function text(node, source) {
  if (node.start == null || node.end == null) return '';
  return source.slice(node.start, node.end);
}

function mergeLimits(limits) {
  const merged = { ...DEFAULT_LIMITS };
  for (const [key, value] of Object.entries(limits ?? {})) {
    if (!(key in merged)) {
      throw new CodeWorldError(
        `未知的限制项 "${key}"（可用：${Object.keys(merged).join(', ')}）`,
        { code: 'limit' },
      );
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new CodeWorldError(`限制项 ${key} 必须是正数`, { code: 'limit' });
    }
    merged[key] = Math.min(value, DEFAULT_LIMITS[key]);
  }
  return Object.freeze(merged);
}

function normalizeInputs(inputs, limits) {
  const vars = {};
  const varNames = [];
  const actions = [];
  if (inputs == null) return { vars, varNames, actions };
  if (typeof inputs !== 'object')
    throw new CodeWorldError('task inputs 必须是对象', { code: 'static' });
  const rawVars = inputs.vars ?? {};
  if (typeof rawVars !== 'object' || rawVars === null)
    throw new CodeWorldError('inputs.vars 必须是对象', { code: 'static' });
  for (const [name, value] of Object.entries(rawVars)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new CodeWorldError(
        `场景变量名 "${name}" 不合法（只能使用字母、数字、下划线，且不能以数字开头）`,
        { code: 'static' },
      );
    }
    if (KEYWORDS.has(name) || name === 'printf' || name === 'main') {
      throw new CodeWorldError(`场景变量名 "${name}" 与关键字冲突`, {
        code: 'static',
      });
    }
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < INT_MIN ||
      value > INT_MAX
    ) {
      throw new CodeWorldError(
        `场景变量 "${name}" 必须是 ${INT_MIN} ~ ${INT_MAX} 之间的整数`,
        { code: 'static' },
      );
    }
    if (varNames.length >= limits.maxScenarioVars) {
      throw new CodeWorldError(
        `场景变量过多，上限 ${limits.maxScenarioVars} 个`,
        { code: 'limit' },
      );
    }
    vars[name] = value;
    varNames.push(name);
  }
  const rawActions = inputs.actions ?? [];
  if (!Array.isArray(rawActions))
    throw new CodeWorldError('inputs.actions 必须是数组', { code: 'static' });
  if (rawActions.length > limits.maxScenarioActions) {
    throw new CodeWorldError(
      `场景动作序列过长，上限 ${limits.maxScenarioActions} 个`,
      { code: 'limit' },
    );
  }
  rawActions.forEach((item, index) => {
    const name = typeof item === 'string' ? item : item?.action;
    if (typeof name !== 'string' || !ACTIONS[name]) {
      throw new CodeWorldError(
        `场景动作 "${name ?? String(item)}" 不在白名单内（可用：${Object.keys(ACTIONS).join(' / ')}）`,
        { code: 'static' },
      );
    }
    const spec = ACTIONS[name];
    const args = (typeof item === 'object' && item.args) || [];
    if (!Array.isArray(args) || args.length !== spec.arity) {
      throw new CodeWorldError(`场景动作 ${name} 需要 ${spec.arity} 个参数`, {
        code: 'static',
      });
    }
    for (const a of args) {
      if (
        typeof a !== 'number' ||
        !Number.isInteger(a) ||
        a < INT_MIN ||
        a > INT_MAX
      ) {
        throw new CodeWorldError(`场景动作 ${name} 的参数必须是整数`, {
          code: 'static',
        });
      }
    }
    actions.push({ action: name, args: [...args], index });
  });
  return { vars, varNames, actions };
}

export default runProgram;
