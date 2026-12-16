// Calls the in-process Wallmap server the way the page does: its own Origin and its session token.
import { request } from "node:http";

export interface Api {
  get<T>(route: string): Promise<T>;
  post<T>(route: string, body?: unknown): Promise<T>;
}

export function makeApi(url: string, token: string): Api {
  const base = new URL(url);
  const origin = base.origin;
  const call = <T>(method: "GET" | "POST", route: string, body?: unknown): Promise<T> =>
    new Promise<T>((done, fail) => {
      const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
      const req = request(
        { host: base.hostname, port: base.port, path: route, method, headers: { origin, "x-wallmap-token": token, ...(data ? { "content-type": "application/json", "content-length": data.length } : {}) } },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = {};
            try {
              parsed = text ? JSON.parse(text) : {};
            } catch {
              // not JSON: leave it empty
            }
            if ((res.statusCode ?? 500) >= 400) fail(new Error((parsed as { error?: string }).error ?? `${route} answered ${res.statusCode}`));
            else done(parsed as T);
          });
        },
      );
      req.on("error", fail);
      if (data) req.write(data);
      req.end();
    });
  return { get: (route) => call("GET", route), post: (route, body) => call("POST", route, body ?? {}) };
}
