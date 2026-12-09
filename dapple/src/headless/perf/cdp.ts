// A minimal Chrome DevTools Protocol client over the WebSocket Node has built
// in: send a command and await its result, hear events by method name. One
// connection to the browser; page commands go to a target's session.

type Listener = (params: unknown) => void;

export class CdpError extends Error {
  override name = "CdpError";
  constructor(options: { detail: string }) {
    super(`cli perf: ${options.detail}`);
  }
}

export class Cdp {
  readonly #ws: WebSocket;
  #next = 1;
  readonly #waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; method: string }>();
  readonly #listeners = new Map<string, Set<Listener>>();

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener("message", (e) => this.#message(String(e.data)));
    ws.addEventListener("close", () => {
      for (const w of this.#waiting.values()) w.reject(new CdpError({ detail: `the browser closed the DevTools connection during ${w.method}` }));
      this.#waiting.clear();
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", () => reject(new CdpError({ detail: `could not open the DevTools socket ${url}` })), { once: true });
    });
    return new Cdp(ws);
  }

  #message(text: string): void {
    const msg: unknown = JSON.parse(text);
    if (typeof msg !== "object" || msg === null) return;
    const id: unknown = Reflect.get(msg, "id");
    if (typeof id === "number") {
      const w = this.#waiting.get(id);
      if (w === undefined) return;
      this.#waiting.delete(id);
      const error: unknown = Reflect.get(msg, "error");
      if (error === undefined) w.resolve(Reflect.get(msg, "result"));
      else w.reject(new CdpError({ detail: `${w.method} failed: ${JSON.stringify(error)}` }));
      return;
    }
    const method: unknown = Reflect.get(msg, "method");
    const session: unknown = Reflect.get(msg, "sessionId");
    if (typeof method !== "string") return;
    const keys = typeof session === "string" ? [`${session}:${method}`, method] : [method];
    for (const key of keys) for (const fn of this.#listeners.get(key) ?? []) fn(Reflect.get(msg, "params"));
  }

  /** Send `method`; with `session`, to that target. Resolves with the result object. */
  send(a: { method: string; params?: { readonly [k: string]: unknown }; session?: string }): Promise<unknown> {
    const { method, params, session } = a;
    const id = this.#next++;
    const done = new Promise<unknown>((resolve, reject) => this.#waiting.set(id, { resolve, reject, method }));
    this.#ws.send(JSON.stringify({ id, method, params: params ?? {}, ...(session === undefined ? {} : { sessionId: session }) }));
    return done;
  }

  /** Hear `method` events (of `session`'s target when given); returns the unsubscribe. */
  on(event: { method: string; session?: string }, fn: Listener): () => void {
    const { method, session } = event;
    const key = session === undefined ? method : `${session}:${method}`;
    const set = this.#listeners.get(key) ?? new Set();
    set.add(fn);
    this.#listeners.set(key, set);
    return () => set.delete(fn);
  }

  close(): void {
    this.#ws.close();
  }
}

/** A page target's session: commands and `evaluate`. */
export class Page {
  readonly cdp: Cdp;
  readonly session: string;

  constructor(a: { cdp: Cdp; session: string }) {
    this.cdp = a.cdp;
    this.session = a.session;
  }

  send(method: string, params?: { readonly [k: string]: unknown }): Promise<unknown> {
    return this.cdp.send({ method, ...(params === undefined ? {} : { params }), session: this.session });
  }

  /** Evaluate `expression` in the page, awaiting a promise, and return its value as JSON data. A page exception rejects. */
  async evaluate(expression: string): Promise<unknown> {
    const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    const thrown: unknown = typeof result === "object" && result !== null ? Reflect.get(result, "exceptionDetails") : undefined;
    if (thrown !== undefined) throw new CdpError({ detail: `page script \`${expression.slice(0, 80)}\` threw: ${JSON.stringify(thrown).slice(0, 600)}` });
    const value: unknown = typeof result === "object" && result !== null ? Reflect.get(result, "result") : undefined;
    return typeof value === "object" && value !== null ? Reflect.get(value, "value") : undefined;
  }
}
