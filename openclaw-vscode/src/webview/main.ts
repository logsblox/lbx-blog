interface Row {
  id: string;
  role: "user" | "assistant" | "notice";
  text: string;
  state?: string;
  detail?: string;
}

interface Attachment {
  id: string;
  label: string;
  block: string;
}

interface ViewState {
  status:
    | { state: "disconnected" }
    | { state: "connecting"; detail?: string }
    | { state: "connected"; detail: string }
    | { state: "credentials"; kind: "token" | "password"; detail: string }
    | { state: "pairing"; requestId: string; deviceId: string }
    | { state: "error"; detail: string };
  gatewayUrl: string;
  sessions: { id: string; label: string }[];
  selectedId?: string;
  loading: boolean;
  hasOlder: boolean;
  rows: Row[];
  attachments: Attachment[];
}

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();

const statusEl = element("status");
const urlEl = element("url");
const pairingEl = element("pairing");
const sessionEl = element("session") as HTMLSelectElement;
const messagesEl = element("messages");
const olderEl = element("older");
const attachmentsEl = element("attachments");
const draftEl = element("draft") as HTMLTextAreaElement;
const connectEl = element("connect") as HTMLButtonElement;
const disconnectEl = element("disconnect") as HTMLButtonElement;
const secretEl = element("secret");
const approveEl = element("approve");
const sendEl = element("send") as HTMLButtonElement;

element("connect").addEventListener("click", () => vscode.postMessage({ type: "connect" }));
element("disconnect").addEventListener("click", () => vscode.postMessage({ type: "disconnect" }));
element("secret").addEventListener("click", () => vscode.postMessage({ type: "enterSecret" }));
element("approve").addEventListener("click", () => vscode.postMessage({ type: "copyApproval" }));
element("settings").addEventListener("click", () => vscode.postMessage({ type: "openSettings" }));
element("attachSelection").addEventListener("click", () => vscode.postMessage({ type: "attachSelection" }));
element("attachFile").addEventListener("click", () => vscode.postMessage({ type: "attachFile" }));
element("send").addEventListener("click", send);
sessionEl.addEventListener("change", () => vscode.postMessage({ type: "select", id: sessionEl.value }));
draftEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    send();
  }
});

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  const message = event.data;
  if (typeof message !== "object" || message === null || !("type" in message)) return;
  if (message.type === "sent") {
    draftEl.value = "";
    return;
  }
  if (message.type === "state" && "state" in message) render(message.state as ViewState);
});

vscode.postMessage({ type: "ready" });

function send(): void {
  const text = draftEl.value;
  if (!text.trim() && attachmentsEl.childElementCount === 0) return;
  vscode.postMessage({ type: "send", text });
}

function render(state: ViewState): void {
  statusEl.textContent = statusText(state);
  urlEl.textContent = state.gatewayUrl;
  const connected = state.status.state === "connected";
  connectEl.disabled = state.status.state === "connecting" || connected;
  disconnectEl.disabled = state.status.state === "disconnected";
  sendEl.disabled = !connected || !state.selectedId;
  sessionEl.disabled = !connected;
  secretEl.classList.toggle("hidden", state.status.state !== "credentials" && state.status.state !== "error");
  approveEl.classList.toggle("hidden", state.status.state !== "pairing");
  pairingEl.textContent =
    state.status.state === "pairing"
      ? `Approve request ${state.status.requestId} on the Gateway host, then connect again. Device ${state.status.deviceId}.`
      : state.status.state === "credentials" || state.status.state === "error"
        ? state.status.detail
        : "";

  const selected = state.selectedId ?? "";
  sessionEl.replaceChildren(
    ...state.sessions.map((session) => {
      const option = document.createElement("option");
      option.value = session.id;
      option.textContent = session.label;
      option.selected = session.id === selected;
      return option;
    }),
  );

  messagesEl.replaceChildren(
    ...state.rows.map((row) => {
      const bubble = document.createElement("div");
      bubble.className = `bubble ${row.role}`;
      bubble.textContent = row.text || (row.state === "streaming" ? "…" : "");
      if (row.state || row.detail) {
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = [row.state, row.detail].filter(Boolean).join(" · ");
        bubble.append(meta);
      }
      if (row.state === "unconfirmed" || row.state === "failed") {
        const retry = document.createElement("button");
        retry.className = "secondary";
        retry.textContent = row.state === "unconfirmed" ? "Retry" : "Dismiss";
        retry.addEventListener("click", () =>
          vscode.postMessage({ type: row.state === "unconfirmed" ? "retry" : "discard", id: row.id }),
        );
        bubble.append(retry);
      }
      return bubble;
    }),
  );
  if (state.loading) {
    const loading = document.createElement("div");
    loading.className = "muted";
    loading.textContent = "Loading conversation…";
    messagesEl.append(loading);
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
  olderEl.classList.toggle("hidden", !state.hasOlder);

  attachmentsEl.replaceChildren(
    ...state.attachments.map((attachment) => {
      const box = document.createElement("div");
      box.className = "attachment";
      const title = document.createElement("div");
      title.textContent = `Will send: ${attachment.label}`;
      const remove = document.createElement("button");
      remove.className = "secondary";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => vscode.postMessage({ type: "removeAttachment", id: attachment.id }));
      const preview = document.createElement("pre");
      preview.textContent = attachment.block;
      box.append(title, remove, preview);
      return box;
    }),
  );
}

function statusText(state: ViewState): string {
  switch (state.status.state) {
    case "disconnected":
      return "Disconnected";
    case "connecting":
      return state.status.detail ?? "Connecting…";
    case "connected":
      return `Connected · ${state.status.detail}`;
    case "credentials":
      return "Gateway secret required";
    case "pairing":
      return "Waiting for device approval";
    case "error":
      return "Connection failed";
  }
}

function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}
