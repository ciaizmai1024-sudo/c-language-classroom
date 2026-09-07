'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  ArrowUp,
  Plus,
  LogOut,
  Terminal,
  Check,
  CircleHelp,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
} from '@/components/ui/table';
const topics = ['输入输出与运算符', '选择结构', '循环结构', '数组', '函数'];
const modes = ['启发式答疑', '程序调试', '同类练习'];
const levels = ['', '基础巩固', '进阶练习', '综合应用'];
type User = { id: string; name: string; role: string };
type Conversation = { id: string; topic: string; mode: string; title: string };
type Message = { role: string; content: string };
type Mistake = { id: number; topic: string; note: string; resolved: number };
type Progress = {
  topic: string;
  level: number;
  total: number;
  correct: number;
};
type Question = {
  id: string;
  topic: string;
  level: number;
  text: string;
  options: string[];
  ticket: string;
  repeated: boolean;
};
type Result = { correct: boolean; answer: string; explanation: string };
type Records = {
  students: {
    id: string;
    name: string;
    conversations: number;
    attempts: number;
    correct: number;
    mistakes: number;
  }[];
  topics: { topic: string; count: number }[];
  attempts: unknown[];
};
async function api<T>(
  path: string,
  method = 'GET',
  data?: unknown,
): Promise<T> {
  const r = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Classroom-Request': '1' },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const value = (await r.json()) as T & { error?: string };
  if (!r.ok) {
    if (r.status === 401 && path !== '/login')
      window.dispatchEvent(new Event('session-expired'));
    throw Error(value.error || '请求失败，请重试。');
  }
  return value;
}
function Choice({
  label,
  value,
  values,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  values: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="choice">
      <span>{label}</span>
      <Select
        value={value}
        onValueChange={(v) => v && onChange(v)}
        disabled={disabled}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {values.map((v) => (
            <SelectItem value={v} key={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function MessageText({ text }: { text: string }) {
  return (
    <div className="message-text">
      {text.split(/(```[\s\S]*?```)/g).map((part, i) =>
        part.startsWith('```') ? (
          <pre key={i}>
            <code>{part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')}</code>
          </pre>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </div>
  );
}
export default function Home() {
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [tab, setTab] = useState('chat');
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{
    connected: boolean;
    ready: boolean;
    model: string;
  } | null>(null);
  const [topic, setTopic] = useState('循环结构'),
    [mode, setMode] = useState(modes[0]);
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [active, setActive] = useState<Conversation | null>(null),
    [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(''),
    [sending, setSending] = useState(false),
    [loadingConversation, setLoadingConversation] = useState(false);
  const [mistakes, setMistakes] = useState<Mistake[]>([]),
    [progress, setProgress] = useState<Progress[]>([]),
    [records, setRecords] = useState<Records | null>(null);
  const [question, setQuestion] = useState<Question | null>(null),
    [answer, setAnswer] = useState(''),
    [result, setResult] = useState<Result | null>(null),
    [practiceTopic, setPracticeTopic] = useState('循环结构');
  const abort = useRef<AbortController | null>(null),
    end = useRef<HTMLDivElement>(null),
    streaming = useRef(false),
    requestVersion = useRef(0);
  async function refresh() {
    const [c, m, p] = await Promise.all([
      api<Conversation[]>('/conversations'),
      api<Mistake[]>('/mistakes'),
      api<Progress[]>('/progress'),
    ]);
    setConversations(c);
    setMistakes(m);
    setProgress(p);
  }
  async function checkModel() {
    setStatus(await api('/status'));
  }
  function clearUser() {
    abort.current?.abort();
    requestVersion.current++;
    setUser(null);
    setConversations([]);
    setMessages([]);
    setActive(null);
    setMistakes([]);
    setProgress([]);
    setRecords(null);
    setQuestion(null);
    setResult(null);
    setStatus(null);
    setInput('');
    setTab('chat');
  }
  useEffect(() => {
    api<User>('/me')
      .then(setUser)
      .catch(() => {})
      .finally(() => setChecking(false));
    const handler = () => {
      clearUser();
      setError('登录已过期，请重新登录。');
    };
    window.addEventListener('session-expired', handler);
    return () => {
      window.removeEventListener('session-expired', handler);
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (user) {
      refresh().catch((e) => setError(e.message));
      checkModel().catch((e) => setError(e.message));
    }
  }, [user]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [messages]);
  async function act(fn: () => Promise<void>) {
    setError('');
    setNotice('');
    setPending(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(async () => {
      setUser(
        await api<User>('/login', 'POST', {
          id: f.get('id'),
          password: f.get('password'),
        }),
      );
    });
  }
  function newChat() {
    requestVersion.current++;
    setActive(null);
    setMessages([]);
    setInput('');
    setError('');
    setNotice('');
    setLoadingConversation(false);
  }
  async function openConversation(c: Conversation) {
    const version = ++requestVersion.current;
    setLoadingConversation(true);
    await act(async () => {
      const data = await api<Message[]>('/conversations/' + c.id);
      if (version !== requestVersion.current) return;
      setActive(c);
      setTopic(c.topic);
      setMode(c.mode);
      setMessages(data);
      setInput('');
    });
    if (version === requestVersion.current) setLoadingConversation(false);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || streaming.current || loadingConversation) return;
    streaming.current = true;
    setError('');
    setNotice('');
    setSending(true);
    const content = input.trim(),
      prior = messages,
      version = requestVersion.current;
    let completed = false;
    try {
      let c = active;
      if (!c) {
        c = await api<Conversation>('/conversations', 'POST', { topic, mode });
        setActive(c);
      }
      setInput('');
      setMessages([
        ...prior,
        { role: 'user', content },
        { role: 'assistant', content: '' },
      ]);
      abort.current = new AbortController();
      const r = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Classroom-Request': '1',
        },
        body: JSON.stringify({ conversationId: c.id, content }),
        signal: abort.current.signal,
      });
      if (!r.ok) {
        const data = (await r.json()) as { error: string };
        if (r.status === 401)
          window.dispatchEvent(new Event('session-expired'));
        throw Error(data.error);
      }
      if (!r.body) throw Error('响应为空。');
      const reader = r.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '',
        text = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === 'error') throw Error(event.message);
          if (event.type === 'done') completed = true;
          if (event.type === 'delta') {
            text += event.text;
            setMessages([
              ...prior,
              { role: 'user', content },
              { role: 'assistant', content: text },
            ]);
          }
        }
      }
      if (!completed) throw Error('回复中断，本轮尚未确认保存。');
      await refresh();
    } catch (e) {
      if (version !== requestVersion.current) return;
      setError(
        (e as Error).name === 'AbortError'
          ? '已停止生成。'
          : '本轮发送失败：' + (e as Error).message,
      );
      setInput(content);
      setMessages(prior);
    } finally {
      setSending(false);
      streaming.current = false;
      abort.current = null;
    }
  }
  async function loadQuestion() {
    await act(async () => {
      setQuestion(
        await api<Question>(
          '/practice?topic=' + encodeURIComponent(practiceTopic),
        ),
      );
      setAnswer('');
      setResult(null);
    });
  }
  if (checking)
    return (
      <main className="loading" role="status">
        正在打开学习室…
      </main>
    );
  if (!user)
    return (
      <main className="login-page">
        <section className="login-intro">
          <div className="wordmark">
            <span className="brand-icon">
              C<span>_</span>
            </span>
            <span>C 语言学习室</span>
          </div>
          <div className="intro-copy">
            <p className="eyebrow">职教高考 · 高一程序设计</p>
            <h1>
              把每一次报错，
              <br />
              变成一次理解。
            </h1>
            <p>
              从一个提示开始，自己找到下一步。
              <br />
              你的代码、问题与学习记录，都留在课堂的 Mac 上。
            </p>
            <div className="teaching-steps">
              <span>01 检查方向</span>
              <span>02 定位问题</span>
              <span>03 理解原理</span>
            </div>
          </div>
          <div className="local-foot">
            <ShieldCheck size={18} /> 本地模型 · 课堂使用
          </div>
        </section>
        <section className="login-form">
          <form onSubmit={login}>
            <div className="small-icon">
              <BookOpen />
            </div>
            <h2>进入学习室</h2>
            <p className="muted">使用教师分配的学号和密码登录。</p>
            <label htmlFor="student-id">学号 / 教师账号</label>
            <Input
              id="student-id"
              name="id"
              autoComplete="username"
              required
              maxLength={32}
              placeholder="请输入学号"
            />
            <label htmlFor="password">密码</label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              placeholder="请输入密码"
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending} className="login-button">
              {pending ? '正在登录…' : '登录学习室'}{' '}
              <ArrowUp className="rotate-90" />
            </Button>
            <p className="privacy">
              忘记密码请联系教师。对话按账号单独保存；教师可查看练习统计和错题数量。首次登录后请修改密码。
            </p>
          </form>
        </section>
      </main>
    );
  return (
    <main className="workspace">
      <header className="topbar">
        <div className="wordmark">
          <span className="brand-icon">
            C<span>_</span>
          </span>
          <div>
            C 语言学习室<small>职教高考 · 课堂学习助手</small>
          </div>
        </div>
        <div className="account">
          <span>
            {user.name} <small>{user.id}</small>
          </span>
          <Button
            variant="ghost"
            disabled={sending || pending}
            onClick={() =>
              act(async () => {
                await api('/logout', 'POST', {});
                clearUser();
              })
            }
          >
            <LogOut />
            退出
          </Button>
        </div>
      </header>
      <div className="workspace-body">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">LEARNING WORKSPACE</p>
            <h1>今天，弄懂一个新问题。</h1>
          </div>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => act(checkModel)}
            className="model-status"
          >
            <span className={'status-dot ' + (status?.ready ? 'online' : '')} />
            {status === null
              ? '正在检查模型'
              : status.ready
                ? '本地模型已连接'
                : status.connected
                  ? '模型待配置'
                  : '模型待连接'}
            <RotateCcw size={14} />
          </Button>
        </div>
        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (!sending && !loadingConversation) {
              setTab(String(v));
              setError('');
              setNotice('');
              if (v === 'teacher')
                act(async () =>
                  setRecords(await api<Records>('/teacher/records')),
                );
            }
          }}
        >
          <TabsList className="main-tabs">
            <TabsTrigger value="chat" disabled={sending}>
              学习对话
            </TabsTrigger>
            <TabsTrigger value="practice" disabled={sending}>
              分层练习
            </TabsTrigger>
            <TabsTrigger value="mistakes" disabled={sending}>
              我的错题
            </TabsTrigger>
            <TabsTrigger value="progress" disabled={sending}>
              学习记录
            </TabsTrigger>
            {user.role === 'teacher' && (
              <TabsTrigger value="teacher" disabled={sending}>
                教师概览
              </TabsTrigger>
            )}
            <TabsTrigger value="settings" disabled={sending}>
              账号设置
            </TabsTrigger>
          </TabsList>
          {error && (
            <div className="error banner" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="notice banner" role="status">
              {notice}
            </div>
          )}
          <TabsContent value="chat">
            <div className="chat-layout">
              <section className="history-panel">
                <Button
                  className="new-chat"
                  disabled={sending || pending}
                  onClick={newChat}
                >
                  <Plus />
                  开始新问题
                </Button>
                <h2>最近的对话</h2>
                <div className="history-list">
                  {!conversations.length && (
                    <p className="muted">第一次提问后，对话会保存在这里。</p>
                  )}
                  {conversations.map((c) => (
                    <Button
                      variant="ghost"
                      disabled={sending || loadingConversation}
                      className={
                        'history-item ' +
                        (active?.id === c.id ? 'selected' : '')
                      }
                      key={c.id}
                      onClick={() => openConversation(c)}
                    >
                      <span>{c.title}</span>
                      <small>{c.topic}</small>
                    </Button>
                  ))}
                </div>
                <div className="history-note">
                  <CircleHelp size={18} />
                  <p>
                    先写出你的尝试，再说说卡在哪里。老师和 AI 都能更好地帮助你。
                  </p>
                </div>
              </section>
              <section className="chat-panel">
                <div className="chat-toolbar">
                  <Choice
                    label="知识点"
                    value={topic}
                    values={topics}
                    onChange={setTopic}
                    disabled={!!active || sending}
                  />
                  <Choice
                    label="学习方式"
                    value={mode}
                    values={modes}
                    onChange={setMode}
                    disabled={!!active || sending}
                  />
                  <span className="model-name" title={status?.model}>
                    {status?.model || 'oMLX'}
                  </span>
                </div>
                <div
                  className="chat-messages"
                  aria-busy={sending || loadingConversation}
                >
                  {loadingConversation ? (
                    <p className="muted">正在读取对话…</p>
                  ) : messages.length === 0 ? (
                    <div className="chat-welcome">
                      <div className="small-icon">
                        <Terminal />
                      </div>
                      <h2>把问题说清楚，思路就近了一步。</h2>
                      <p>
                        粘贴 C 语言代码、运行结果或你的想法。
                        <br />
                        学习助手会先给提示，留给你动手修改的空间。
                      </p>
                      <div className="starter-prompts">
                        {[
                          'i < 10 和 i <= 10，循环次数差在哪里？',
                          '我的程序结果不对，应该从哪里开始检查？',
                          '给我一道当前知识点的基础练习，先别给答案。',
                        ].map((text) => (
                          <Button
                            variant="outline"
                            key={text}
                            onClick={() => setInput(text)}
                          >
                            {text}
                            <Plus size={16} />
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m, i) => (
                      <article className={'message ' + m.role} key={i}>
                        <div className="message-label">
                          {m.role === 'user' ? '你' : '学习助手'}
                          {m.role === 'assistant' &&
                          sending &&
                          i === messages.length - 1
                            ? ' · 正在思考 / 生成'
                            : ''}
                        </div>
                        <MessageText text={m.content || '等待本地模型回复…'} />
                        {m.role === 'assistant' && !sending && (
                          <Button
                            variant="ghost"
                            className="save-note"
                            disabled={pending}
                            onClick={() =>
                              act(async () => {
                                await api('/mistakes', 'POST', {
                                  topic: active?.topic || topic,
                                  note: (
                                    (messages[i - 1]?.content || '') +
                                    '\n\n' +
                                    m.content
                                  ).slice(0, 3000),
                                });
                                await refresh();
                                setNotice(
                                  '已加入错题本，可在“我的错题”中复习。',
                                );
                              })
                            }
                          >
                            <BookOpen size={14} />
                            记入错题本
                          </Button>
                        )}
                      </article>
                    ))
                  )}
                  <div ref={end} />
                </div>
                <form className="composer" onSubmit={send}>
                  <Textarea
                    aria-label="问题或代码"
                    placeholder="输入问题或粘贴代码，描述你已经尝试的步骤…"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={6000}
                    disabled={sending || loadingConversation}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        (e.ctrlKey || e.metaKey) &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <div className="composer-bottom">
                    <span>
                      AI 回复仅作学习参考，请结合教材核验。
                      <small>Ctrl / ⌘ + Enter 发送</small>
                    </span>
                    {sending ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => abort.current?.abort()}
                      >
                        停止生成
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        disabled={!input.trim() || loadingConversation}
                      >
                        <ArrowUp />
                        发送问题
                      </Button>
                    )}
                  </div>
                </form>
              </section>
            </div>
          </TabsContent>
          <TabsContent value="practice">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>按知识点练习</h2>
                  <p>
                    连续答对 3 次提升一级；连续答错 2
                    次降低一级。每个知识点单独记录。
                  </p>
                </div>
                <Choice
                  label="知识点"
                  value={practiceTopic}
                  values={topics}
                  onChange={(v) => {
                    setPracticeTopic(v);
                    setQuestion(null);
                    setResult(null);
                  }}
                  disabled={pending}
                />
              </div>
              <p className="muted">
                内置 15 道原创示例题，每个知识点每级 1
                题，会重复出现。当前记录用于验证教学流程，不作为正式能力测评。
              </p>
              {!question ? (
                <Button disabled={pending} onClick={loadQuestion}>
                  开始练习
                </Button>
              ) : (
                <div className="question">
                  <span className="topic-label">
                    {question.topic} · {levels[question.level]} · 原创题
                    {question.repeated ? ' · 复习题' : ''}
                  </span>
                  <h3>{question.text}</h3>
                  <RadioGroup
                    aria-label="选择答案"
                    value={answer}
                    onValueChange={(v) => setAnswer(String(v))}
                    disabled={!!result || pending}
                  >
                    {question.options.map((o, i) => (
                      <label className="answer-choice" key={o}>
                        <RadioGroupItem value={o} />
                        <span>
                          {String.fromCharCode(65 + i)}. {o}
                        </span>
                      </label>
                    ))}
                  </RadioGroup>
                  {!result ? (
                    <Button
                      disabled={!answer || pending}
                      onClick={() =>
                        act(async () => {
                          setResult(
                            await api<Result>('/practice', 'POST', {
                              ticket: question.ticket,
                              answer,
                            }),
                          );
                          await refresh();
                        })
                      }
                    >
                      提交答案
                    </Button>
                  ) : (
                    <div className="result" role="status">
                      <h3>
                        {result.correct ? '回答正确' : '再看一下这个知识点'}
                      </h3>
                      <p>
                        答案：{result.answer}。{result.explanation}
                      </p>
                      {!result.correct && <p>本题已自动加入错题本。</p>}
                      <Button onClick={loadQuestion} disabled={pending}>
                        继续练习
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </TabsContent>
          <TabsContent value="mistakes">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>我的错题</h2>
                  <p>留下出错的原因，再用一次独立解答检查自己。</p>
                </div>
                <span>
                  {mistakes.filter((m) => !m.resolved).length} 条待复习
                </span>
              </div>
              {!mistakes.length ? (
                <p className="empty-state">
                  还没有错题。练习中的错答会自动记录，也可以把对话中的解释记在这里。
                </p>
              ) : (
                mistakes.map((m) => (
                  <article
                    className={'mistake ' + (m.resolved ? 'resolved' : '')}
                    key={m.id}
                  >
                    <div className="section-heading">
                      <span className="topic-label">{m.topic}</span>
                      <Button
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          act(async () => {
                            await api('/mistakes/' + m.id, 'PATCH', {
                              resolved: !m.resolved,
                            });
                            await refresh();
                          })
                        }
                      >
                        {m.resolved ? (
                          <>
                            <Check />
                            已掌握 · 标为待复习
                          </>
                        ) : (
                          '标记已掌握'
                        )}
                      </Button>
                    </div>
                    <MessageText text={m.note} />
                  </article>
                ))
              )}
            </section>
          </TabsContent>
          <TabsContent value="progress">
            <section className="content-panel">
              <h2>我的学习记录</h2>
              <p className="muted">
                分层跟随知识点变化，不给学生固定贴标签。以下仅统计内置练习。
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    {['知识点', '当前练习层级', '完成题次', '答对题次'].map(
                      (t) => (
                        <TableHead key={t}>{t}</TableHead>
                      ),
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {progress.map((p) => (
                    <TableRow key={p.topic}>
                      <TableCell>{p.topic}</TableCell>
                      <TableCell>{levels[p.level]}</TableCell>
                      <TableCell>{p.total}</TableCell>
                      <TableCell>{p.correct}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </TabsContent>
          <TabsContent value="teacher">
            <section className="content-panel">
              <div className="section-heading">
                <div>
                  <h2>课堂学习概览</h2>
                  <p>
                    真实练习记录，不推断或预设教学效果。当前版本按整个平台统计。
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    act(async () =>
                      setRecords(await api<Records>('/teacher/records')),
                    )
                  }
                >
                  刷新记录
                </Button>
              </div>
              {records && (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {[
                          '学号',
                          '姓名',
                          '对话数',
                          '练习题次',
                          '答对题次',
                          '待复习错题',
                        ].map((t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {records.students.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell>{s.id}</TableCell>
                          <TableCell>{s.name}</TableCell>
                          <TableCell>{s.conversations}</TableCell>
                          <TableCell>{s.attempts}</TableCell>
                          <TableCell>{s.correct}</TableCell>
                          <TableCell>{s.mistakes}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {!records.students.length && (
                    <p className="empty-state">
                      尚未创建学生账号，请在 Mac
                      上通过账号管理命令创建或批量导入。
                    </p>
                  )}
                  <h3 className="subheading">待复习错题分布</h3>
                  {records.topics.length ? (
                    records.topics.map((t) => (
                      <p key={t.topic}>
                        {t.topic}：{t.count} 条
                      </p>
                    ))
                  ) : (
                    <p className="muted">暂无错题记录。</p>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(records, null, 2)], {
                          type: 'application/json',
                        }),
                      );
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = '课堂学习记录.json';
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    导出学习记录 JSON
                  </Button>
                </>
              )}
            </section>
          </TabsContent>
          <TabsContent value="settings">
            <section className="content-panel">
              <h2>修改密码</h2>
              <p className="muted">
                设置至少 10 位的新密码。保存后会退出此账号的所有登录。
              </p>
              <form
                className="password-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  act(async () => {
                    if (f.get('new') !== f.get('confirm'))
                      throw Error('两次输入的新密码不同。');
                    await api('/password', 'POST', {
                      oldPassword: f.get('old'),
                      newPassword: f.get('new'),
                    });
                    clearUser();
                    setError('密码已更新，请重新登录。');
                  });
                }}
              >
                <label>
                  原密码
                  <Input
                    name="old"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={128}
                  />
                </label>
                <label>
                  新密码
                  <Input
                    name="new"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={10}
                    maxLength={128}
                  />
                </label>
                <label>
                  确认新密码
                  <Input
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={10}
                    maxLength={128}
                  />
                </label>
                <Button type="submit" disabled={pending}>
                  保存新密码
                </Button>
              </form>
            </section>
          </TabsContent>
        </Tabs>
        <footer className="workspace-footer">
          教师主导教学，AI 辅助思考。
          <span>数据存储在本地 Mac · 不执行学生代码</span>
        </footer>
      </div>
    </main>
  );
}
