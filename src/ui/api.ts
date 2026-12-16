// The page's calls to its own server. Writes carry the session token (the server also checks Origin).
let token = "";

async function readError(res: Response): Promise<Error> {
  let message = `The server answered ${res.status}.`;
  try {
    message = ((await res.json()) as { error?: string }).error ?? message;
  } catch {
    // keep the plain message
  }
  // On the network listener a device with no valid cookie (a home-screen app of iOS has its own) goes to the pair view.
  if (res.status === 401 && message === "This device is not paired." && location.pathname !== "/pair") location.replace("/pair");
  return Object.assign(new Error(message), { status: res.status });
}

export async function get<T>(route: string): Promise<T> {
  const res = await fetch(route, { cache: "no-store" });
  if (!res.ok) throw await readError(res);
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
