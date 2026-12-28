export type User = { id: string; name: string; role: string };

export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Classroom-Request": "1" },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const value = (await r.json()) as T & { error?: string };
  if (!r.ok) {
    if (r.status === 401 && path !== "/login" && path !== "/me")
      window.dispatchEvent(new Event("session-expired"));
    throw Error(value.error || "请求失败，请重试。");
  }
  return value;
}
