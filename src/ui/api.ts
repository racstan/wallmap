// The page's calls to its own server. Writes carry the session token (the server also checks Origin).
let token = "";

async function readError(res: Response): Promise<Error> {
  try {
    return new Error(((await res.json()) as { error?: string }).error ?? `The server answered ${res.status}.`);
  } catch {
    return new Error(`The server answered ${res.status}.`);
  }
}

export async function get<T>(route: string): Promise<T> {
  const res = await fetch(route, { cache: "no-store" });
  if (!res.ok) throw Object.assign(await readError(res), { status: res.status });
  return (await res.json()) as T;
}

async function ensureToken(): Promise<void> {
  if (!token) token = ((await get<{ token: string }>("/api/session")).token);
}

export async function post<T>(route: string, body: unknown = {}): Promise<T> {
  await ensureToken();
  const res = await fetch(route, { method: "POST", headers: { "x-wallmap-token": token, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw await readError(res);
  return (await res.json()) as T;
}

export async function upload<T>(route: string, file: Blob, headers: Record<string, string> = {}): Promise<T> {
  await ensureToken();
  const res = await fetch(route, { method: "POST", headers: { "x-wallmap-token": token, "content-type": "application/octet-stream", ...headers }, body: file });
  if (!res.ok) throw await readError(res);
  return (await res.json()) as T;
}
