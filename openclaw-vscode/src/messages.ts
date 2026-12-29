export type ConnectionStatus =
  | { state: "disconnected" }
  | { state: "connecting"; detail?: string }
  | { state: "connected"; detail: string }
  | { state: "credentials"; kind: "token" | "password"; detail: string }
  | { state: "pairing"; requestId: string; deviceId: string }
  | { state: "error"; detail: string };

export type RowState = "sending" | "sent" | "unconfirmed" | "failed" | "streaming";

export interface Row {
  id: string;
  role: "user" | "assistant" | "notice";
  text: string;
  state?: RowState;
  detail?: string;
}

export interface SessionOption {
  id: string;
  label: string;
}

export interface Attachment {
  id: string;
  label: string;
  block: string;
}

export interface ViewState {
  status: ConnectionStatus;
  gatewayUrl: string;
  sessions: SessionOption[];
  selectedId?: string;
  loading: boolean;
  hasOlder: boolean;
  rows: Row[];
  attachments: Attachment[];
}

export type HostMessage = { type: "state"; state: ViewState } | { type: "sent" };

export type ViewMessage =
  | { type: "ready" }
  | { type: "connect" }
  | { type: "disconnect" }
  | { type: "enterSecret" }
  | { type: "copyApproval" }
  | { type: "openSettings" }
  | { type: "attachFile" }
  | { type: "attachSelection" }
  | { type: "removeAttachment"; id: string }
  | { type: "select"; id: string }
  | { type: "send"; text: string }
  | { type: "retry"; id: string }
  | { type: "discard"; id: string };

const SIMPLE = new Set([
  "ready",
  "connect",
  "disconnect",
  "enterSecret",
  "copyApproval",
  "openSettings",
  "attachFile",
  "attachSelection",
]);

export function readViewMessage(value: unknown): ViewMessage | undefined {
  if (typeof value !== "object" || value === null || !("type" in value) || typeof value.type !== "string") {
    return undefined;
  }
  const message = value as { type: string; id?: unknown; text?: unknown };
  if (SIMPLE.has(message.type)) return { type: message.type } as ViewMessage;
  if (message.type === "send" && typeof message.text === "string") return { type: "send", text: message.text };
  if (
    (message.type === "select" ||
      message.type === "retry" ||
      message.type === "discard" ||
      message.type === "removeAttachment") &&
    typeof message.id === "string" &&
    message.id.length > 0 &&
    message.id.length <= 512
  ) {
    return { type: message.type, id: message.id };
  }
  return undefined;
}
