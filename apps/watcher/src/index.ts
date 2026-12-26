import type {
  DurableObjectNamespace,
  DurableObjectState,
  Fetcher,
  RateLimit,
  Request as WorkerRequest,
} from "@cloudflare/workers-types";
import { advance, apply, parseCommand, overview, type Task, type Command } from "./jobs";
import { checkPublicKey, identity } from "./push";

type Env = {
  ASSETS: Fetcher;
  WATCHES: DurableObjectNamespace;
  REQUESTS: RateLimit;
  STARTS: RateLimit;
  WEB_PUSH_KEY: string;
};

function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Strict-Transport-Security": "max-age=31536000",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

async function readBody(request: WorkerRequest) {
  const max = 5120;
  if (!request.body || Number(request.headers.get("content-length")) > max) throw new Error();
  const reader = request.body.getReader();
  const bytes = new Uint8Array(max);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  return body as Record<string, unknown>;
}

async function digest(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request: WorkerRequest, env: Env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/bridge-watch") return env.ASSETS.fetch(request);
    if (
      request.method !== "POST" ||
      url.search ||
      request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return json({ error: "Expected a same-origin JSON request." }, 400);
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "local";
      if (!(await env.REQUESTS.limit({ key: ip })).success) return json({ error: "Wait a minute." }, 429);
      const body = await readBody(request).catch(() => null);
      if (!body) return json({ error: "Invalid request." }, 400);
      if (body.action === "key") return json({ publicKey: (await identity(env.WEB_PUSH_KEY)).publicKey });
      const token = request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (!token && body.action !== "ack") return json({ error: "Missing device authorization." }, 401);
      let cmd: Command;
      try {
        cmd = parseCommand(body);
        if ("keys" in cmd && cmd.keys) await checkPublicKey(cmd.keys);
      } catch {
        return json({ error: "Invalid transfer or push service." }, 400);
      }
      const device = cmd.action === "ack" ? cmd.device : await digest(token!);
      if (cmd.action === "start" || cmd.action === "test" || cmd.action === "retry") {
        if (cmd.keys) cmd.device = device;
        if (
          !(await env.STARTS.limit({ key: "ip/" + ip })).success ||
          !(await env.STARTS.limit({ key: "push/" + (await digest(cmd.endpoint)) })).success
        )
          return json({ error: "Too many registrations." }, 429);
        await identity(env.WEB_PUSH_KEY);
      }
      // Only forward a reconstructed command. Never persist the bearer
      // credential or include it in a URL, log, response or object name.
      const stub = env.WATCHES.get(env.WATCHES.idFromName(device));
      return await stub.fetch("https://internal/watch", { method: "POST", body: JSON.stringify(cmd) });
    } catch {
      return json({ error: "Background checks are temporarily unavailable." }, 503);
    }
  },
};

export class BridgeWatcher {
  private running?: { id: string; controller: AbortController };
  constructor(
    private readonly ctx: DurableObjectState,
    private readonly env: Env,
  ) {}

  // Store the schedule and the next wake-up atomically. Never hold the
  // transaction open over a provider call. Cancellation stays responsive.
  private update<T>(change: (jobs: Task[], now: number) => T) {
    return this.ctx.storage.transaction(async (tx) => {
      const now = Date.now();
      const jobs = ((await tx.get<Task[]>("jobs")) ?? []).filter((j) => j.expires > now);
      const result = change(jobs, now);
      if (!jobs.length) {
        await tx.delete("jobs");
        await tx.deleteAlarm();
      } else {
        await tx.put("jobs", jobs);
        await tx.setAlarm(Math.max(now + 1000, Math.min(...jobs.map((j) => Math.min(j.expires, j.next)))));
      }
      return result;
    });
  }

  async fetch(request: Request) {
    const cmd = (await request.json()) as Command;
    if (cmd.action === "list") {
      const jobs = await this.ctx.storage.get<Task[]>("jobs");
      return json(overview((jobs ?? []).filter((j) => j.expires > Date.now())));
    }
    const { ok, jobs } = await this.update((jobs, now) => ({ ok: apply(jobs, cmd, now), jobs }));
    if (cmd.action === "ack") return json({ ok: true });
    if (!ok) return json({ error: "Stop an existing watch first." }, 409);
    const active = this.running;
    if (active && !jobs.some((j) => j.id === active.id)) active.controller.abort();
    return json(overview(jobs));
  }

  async alarm() {
    // One lookup per invocation. A watchdog covers interruptions, and a
    // fresh identity prevents a stopped/re-added transfer accepting old I/O.
    const job = await this.update((jobs, now) => {
      const due = jobs.filter((j) => j.next <= now).sort((a, b) => a.next - b.next)[0];
      if (due) due.next = now + 120000;
      return due;
    });
    if (!job) return;
    const controller = new AbortController();
    this.running = { id: job.id, controller };
    try {
      await advance(job, this.env.WEB_PUSH_KEY, controller.signal);
      if (controller.signal.aborted) return;
      await this.update((jobs) => {
        const index = jobs.findIndex((j) => j.id === job.id);
        // A fast device may acknowledge before the push service returns.
        if (index !== -1 && !jobs[index].shownAt) jobs[index] = job;
      });
    } finally {
      this.running = undefined;
    }
  }
}
