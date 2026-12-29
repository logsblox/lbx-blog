import { randomUUID } from "node:crypto";
import type { GatewayRequest } from "./gateway.js";
import type { SessionOption } from "./messages.js";
import { type PendingSend, Transcript } from "./transcript.js";
import { asRecord, asText, errorText } from "./values.js";

const HISTORY_LIMIT = 200;
const SESSION_LIMIT = 100;

interface Session extends SessionOption {
  key: string;
  agentId?: string;
}

export class ChatController {
  sessions: Session[] = [];
  selected?: Session;
  loading = false;
  #transcripts = new Map<string, Transcript>();
  #mainKey?: string;
  #historyRun?: { transcript: Transcript; again: boolean };
  #listing = false;
  #listAgain = false;

  constructor(
    private readonly request: GatewayRequest,
    private readonly onChange: () => void,
  ) {}

  get transcript(): Transcript | undefined {
    return this.selected && this.#transcripts.get(this.selected.id);
  }

  reset(): void {
    this.sessions = [];
    this.selected = undefined;
    this.loading = false;
    this.#transcripts.clear();
    this.#historyRun = undefined;
    this.#mainKey = undefined;
    this.onChange();
  }

  async start(hello: unknown): Promise<void> {
    this.#mainKey = asText(asRecord(asRecord(asRecord(hello).snapshot).sessionDefaults).mainSessionKey);
    await this.request("sessions.subscribe", {});
    await this.#refreshSessions();
    const target = this.selected ?? this.sessions.find((session) => session.key === this.#mainKey) ?? this.sessions[0];
    if (target) await this.#open(target);
    await this.#retryUnconfirmed();
  }

  async select(id: string): Promise<void> {
    const next = this.sessions.find((session) => session.id === id);
    if (!next || next.id === this.selected?.id) return;
    const previous = this.selected;
    if (previous) this.request("sessions.messages.unsubscribe", subscriptionParams(previous)).catch(() => undefined);
    await this.#open(next);
  }

  async send(text: string): Promise<void> {
    const session = this.selected;
    const transcript = this.transcript;
    if (!session || !transcript) throw new Error("Select a session first.");
    const pending: PendingSend = { id: randomUUID(), text, sessionId: transcript.sessionId, state: "sending" };
    transcript.pending.set(pending.id, pending);
    transcript.setNotice(undefined);
    await this.#submit(session, transcript, pending);
  }

  async retry(id: string): Promise<void> {
    const session = this.selected;
    const transcript = this.transcript;
    const pending = transcript?.pending.get(id);
    if (!session || !transcript || pending?.state !== "unconfirmed") return;
    if (pending.sessionId && pending.sessionId !== transcript.sessionId) {
      Object.assign(pending, { state: "failed", detail: "The session was reset. Send this as a new message." });
      this.onChange();
      return;
    }
    await this.#submit(session, transcript, pending);
  }

  discard(id: string): void {
    const pending = this.transcript?.pending.get(id);
    if (pending?.state !== "unconfirmed" && pending?.state !== "failed") return;
    this.transcript?.pending.delete(id);
    this.onChange();
  }

  handleEvent(event: string, payload: unknown): void {
    if (event === "sessions.changed") {
      this.#refreshSessions().catch(() => undefined);
      return;
    }
    if ((event !== "chat" && event !== "session.message") || !this.#isSelected(asRecord(payload))) return;
    const transcript = this.transcript;
    if (!transcript) return;
    if (event === "session.message" || transcript.applyChatEvent(payload)) void this.#loadHistory();
    this.onChange();
  }

  async #retryUnconfirmed(): Promise<void> {
    const session = this.selected;
    const transcript = this.transcript;
    if (!session || !transcript) return;
    for (const pending of [...transcript.pending.values()]) {
      if (pending.state === "unconfirmed") await this.retry(pending.id);
    }
  }

  async #open(session: Session): Promise<void> {
    this.selected = session;
    const transcript = this.#transcripts.get(session.id) ?? new Transcript();
    this.#transcripts.set(session.id, transcript);
    transcript.resetLive();
    transcript.setNotice(undefined);
    this.loading = true;
    this.onChange();
    try {
      await this.request("sessions.messages.subscribe", subscriptionParams(session));
    } catch (error) {
      transcript.setNotice(`Live updates are unavailable: ${errorText(error)}`);
    }
    if (this.transcript === transcript) await this.#loadHistory();
  }

  async #submit(session: Session, transcript: Transcript, pending: PendingSend): Promise<void> {
    Object.assign(pending, { state: "sending", detail: undefined });
    this.onChange();
    try {
      await this.request("chat.send", {
        ...sessionParams(session),
        message: pending.text,
        idempotencyKey: pending.id,
        deliver: false,
        ...(pending.sessionId ? { expectedSessionId: pending.sessionId } : {}),
      });
      pending.state = "sent";
    } catch (error) {
      const refused = "gatewayCode" in asRecord(error) && asRecord(error).retryable !== true;
      Object.assign(pending, { state: refused ? "failed" : "unconfirmed", detail: errorText(error) });
    }
    this.onChange();
    if (this.transcript === transcript) await this.#loadHistory();
  }

  async #loadHistory(): Promise<void> {
    const session = this.selected;
    const transcript = this.transcript;
    if (!session || !transcript) return;
    if (this.#historyRun?.transcript === transcript) {
      this.#historyRun.again = true;
      return;
    }
    const run = { transcript, again: true };
    this.#historyRun = run;
    try {
      while (run.again && this.#historyRun === run) {
        run.again = false;
        const finished = transcript.finishedRuns();
        const history = await this.request("chat.history", { ...sessionParams(session), limit: HISTORY_LIMIT });
        transcript.applyHistory(history, finished);
        this.onChange();
      }
    } catch (error) {
      transcript.setNotice(`Could not load the conversation: ${errorText(error)}`);
    } finally {
      if (this.#historyRun === run) {
        this.#historyRun = undefined;
        this.loading = false;
        this.onChange();
      }
    }
  }

  async #refreshSessions(): Promise<void> {
    if (this.#listing) {
      this.#listAgain = true;
      return;
    }
    this.#listing = true;
    try {
      do {
        this.#listAgain = false;
        const result = asRecord(await this.request("sessions.list", { limit: SESSION_LIMIT, includeDerivedTitles: true }));
        const rows = Array.isArray(result.sessions) ? result.sessions : [];
        const sessions = rows.map(toSession).filter((session) => session !== undefined);
        if (this.#mainKey && !sessions.some((session) => session.key === this.#mainKey)) {
          sessions.unshift({ id: sessionId(this.#mainKey), key: this.#mainKey, label: "Main session" });
        }
        const selected = this.selected;
        if (selected && !sessions.some((session) => session.id === selected.id)) sessions.push(selected);
        this.sessions = sessions;
        this.onChange();
      } while (this.#listAgain);
    } finally {
      this.#listing = false;
    }
  }

  #isSelected(payload: Record<string, unknown>): boolean {
    const session = this.selected;
    if (!session || payload.sessionKey !== session.key) return false;
    return session.key.startsWith("agent:") || !payload.agentId || !session.agentId || payload.agentId === session.agentId;
  }
}

function toSession(value: unknown): Session | undefined {
  const row = asRecord(value);
  const key = asText(row.key);
  if (!key) return undefined;
  const agentId = key.startsWith("agent:") ? undefined : asText(row.agentId);
  const title = asText(row.label) ?? asText(row.displayName) ?? asText(row.derivedTitle);
  return { id: sessionId(key, agentId), key, agentId, label: title ? `${title} (${key})` : key };
}

function sessionId(key: string, agentId?: string): string {
  return JSON.stringify([key, agentId ?? null]);
}

function sessionParams({ key, agentId }: Session): Record<string, unknown> {
  return agentId ? { sessionKey: key, agentId } : { sessionKey: key };
}

function subscriptionParams({ key, agentId }: Session): Record<string, unknown> {
  return agentId ? { key, agentId } : { key };
}
