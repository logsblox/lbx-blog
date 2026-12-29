import type { Row, RowState } from "./messages.js";
import { asRecord, asText } from "./values.js";

export interface PendingSend {
  id: string;
  text: string;
  sessionId?: string;
  state: Exclude<RowState, "streaming">;
  detail?: string;
}

interface HistoryRow extends Row {
  runId?: string;
}

interface LiveRun {
  seq: number;
  text: string;
  finished: boolean;
}

export class Transcript {
  sessionId?: string;
  hasOlder = false;
  readonly pending = new Map<string, PendingSend>();
  #history: HistoryRow[] = [];
  #live = new Map<string, LiveRun>();
  #notice?: string;

  resetLive(): void {
    this.#live.clear();
  }

  setNotice(text: string | undefined): void {
    this.#notice = text;
  }

  finishedRuns(): string[] {
    return [...this.#live].filter(([, run]) => run.finished).map(([id]) => id);
  }

  applyHistory(payload: unknown, finishedBeforeRequest: readonly string[]): void {
    const history = asRecord(payload);
    this.sessionId = asText(history.sessionId);
    this.hasOlder = history.hasMore === true;
    this.#history = [];
    const messages = Array.isArray(history.messages) ? history.messages : [];
    messages.forEach((value, index) => {
      const message = asRecord(value);
      const metadata = asRecord(message.__openclaw);
      const submissionId = userSubmissionId(message);
      if (submissionId) this.pending.delete(submissionId);
      if (message.role !== "user" && message.role !== "assistant") return;
      const text = messageText(message);
      if (!text) return;
      this.#history.push({
        id: `history:${asText(metadata.id) ?? "row"}:${index}`,
        role: message.role,
        text: metadata.truncated === true ? `${text}\n[Shortened by the Gateway]` : text,
        runId: asText(metadata.runId),
      });
    });
    for (const runId of finishedBeforeRequest) {
      this.#live.delete(runId);
      if (this.pending.get(runId)?.state === "sent") this.pending.delete(runId);
    }
    const inFlight = asRecord(history.inFlightRun);
    const runId = asText(inFlight.runId);
    if (runId && !this.#live.has(runId)) {
      this.#live.set(runId, { seq: -1, text: asText(inFlight.text) ?? "", finished: false });
    }
  }

  applyChatEvent(payload: unknown): boolean {
    const event = asRecord(payload);
    const runId = asText(event.runId);
    if (!runId || typeof event.seq !== "number") return false;
    const current = this.#live.get(runId);
    if (current && (current.finished || event.seq <= current.seq)) return false;
    if (event.state === "delta") {
      const text = nextText(current, event);
      if (text === undefined) return false;
      this.#live.set(runId, { seq: event.seq, text, finished: false });
      return false;
    }
    if (event.state !== "final" && event.state !== "aborted" && event.state !== "error") return false;
    this.#live.set(runId, { seq: event.seq, text: current?.text ?? "", finished: true });
    if (event.state === "error" && event.suppressErrorNotice !== true) {
      this.#notice = asText(event.errorMessage) ?? "The agent run failed.";
    } else if (event.state === "aborted") {
      this.#notice = "The agent run was stopped.";
    }
    return true;
  }

  rows(): Row[] {
    const rows: Row[] = this.#history.map(({ id, role, text }) => ({ id, role, text }));
    for (const { id, text, state, detail } of this.pending.values()) {
      rows.push({ id, role: "user", text, state, detail });
    }
    for (const [runId, { text, finished }] of this.#live) {
      const persisted = this.#history.some((row) => row.runId === runId && row.text === text);
      if (persisted || (finished && !text)) continue;
      rows.push({ id: `live:${runId}`, role: "assistant", text, state: "streaming" });
    }
    if (this.#notice) rows.push({ id: "notice", role: "notice", text: this.#notice });
    return rows;
  }
}

function nextText(current: LiveRun | undefined, event: Record<string, unknown>): string | undefined {
  if (event.message !== undefined) return messageText(asRecord(event.message));
  if (typeof event.deltaText !== "string") return undefined;
  if (event.replace === true) return event.deltaText;
  return current ? current.text + event.deltaText : undefined;
}

function userSubmissionId(message: Record<string, unknown>): string | undefined {
  if (message.role !== "user") return undefined;
  const key = asText(asRecord(message.__openclaw).idempotencyKey) ?? asText(message.idempotencyKey);
  return key?.replace(/:user$/, "");
}

function messageText(message: Record<string, unknown>): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return asText(message.text) ?? "";
  return message.content
    .map((value) => {
      const block = asRecord(value);
      if (block.type === "text") return asText(block.text) ?? "";
      return block.type === "image" ? "[Image]" : "";
    })
    .filter(Boolean)
    .join("\n\n");
}
