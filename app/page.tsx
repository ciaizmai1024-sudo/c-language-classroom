"use client";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, BookOpen, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type User } from "./api";

const Workspace = lazy(() => import("./workspace"));

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const loginAttempted = useRef(false);
  const workspaceUser = useRef<User | null>(null);
  function changeUser(value: User | null) {
    workspaceUser.current = value;
    setUser(value);
  }
  useEffect(() => {
    let active = true;
    void api<User>("/me").then((restored) => {
      if (active && !loginAttempted.current) changeUser(restored);
    }).catch(() => {});
    function expired() {
      if (!workspaceUser.current) return;
      changeUser(null);
      setError("登录已过期，请重新登录。");
    }
    window.addEventListener("session-expired", expired);
    return () => {
      active = false;
      window.removeEventListener("session-expired", expired);
    };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    loginAttempted.current = true;
    const f = new FormData(e.currentTarget);
    setError("");
    setPending(true);
    try {
      changeUser(await api<User>("/login", "POST", {
        id: f.get("id"),
        password: f.get("password"),
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (user) return (
    <Suspense fallback={<main className="loading" role="status">正在打开学习室…</main>}>
      <Workspace key={user.id} user={user} onExit={() => changeUser(null)} />
    </Suspense>
  );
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
              {pending ? "正在登录…" : "登录学习室"}{" "}
              <ArrowUp className="rotate-90" />
            </Button>
            <p className="privacy">
              忘记密码请联系教师。对话按账号单独保存；教师可查看练习统计和错题数量。首次登录后请修改密码。
            </p>
          </form>
        </section>
      </main>
  );
}
