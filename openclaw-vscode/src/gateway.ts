import { GatewayClient } from "@openclaw/gateway-client";
import { GATEWAY_CLIENT_MODES, GATEWAY_CLIENT_NAMES } from "@openclaw/gateway-protocol/client-info";
import { readConnectErrorDetailCode, readPairingConnectErrorDetails } from "@openclaw/gateway-protocol/connect-error-details";
import { PROTOCOL_VERSION } from "@openclaw/gateway-protocol/version";
import { type CredentialStore, type DeviceToken, rawPublicKey, signDevicePayload } from "./credentials.js";
import type { Endpoint } from "./endpoint.js";
import type { ConnectionStatus } from "./messages.js";
import { asRecord, asText, errorText } from "./values.js";

export const REQUESTED_SCOPES = ["operator.read", "operator.write"];

const CLIENT_CAPS = ["session-scoped-stream-deltas", "chat-only-assistant-text", "no-question-input"];

export type GatewayMethod =
  | "sessions.list"
  | "sessions.subscribe"
  | "sessions.messages.subscribe"
  | "sessions.messages.unsubscribe"
  | "chat.history"
  | "chat.send";

export type GatewayRequest = (method: GatewayMethod, params: Record<string, unknown>) => Promise<unknown>;

export interface SharedSecret {
  kind: "token" | "password";
  value: string;
}

interface GatewayConnectionOptions {
  credentials: CredentialStore;
  clientVersion: string;
  endpoint: () => Endpoint;
  onStatus: (status: ConnectionStatus) => void;
  onReady: (hello: unknown) => void;
  onEvent: (event: string, payload: unknown) => void;
}

export class GatewayConnection {
  status: ConnectionStatus = { state: "disconnected" };
  #client?: GatewayClient;
  #attempt = 0;
  #secret?: SharedSecret;

  constructor(private readonly options: GatewayConnectionOptions) {}

  readonly request: GatewayRequest = async (method, params) => {
    if (!this.#client || this.status.state !== "connected") throw new Error("Not connected to the Gateway.");
    return this.#client.request(method, params);
  };

  async connect(secret?: SharedSecret): Promise<void> {
    this.#stopClient();
    const attempt = this.#attempt;
    if (secret) this.#secret = secret;
    this.#setStatus({ state: "connecting" });
    try {
      const endpoint = this.options.endpoint();
      const identity = await this.options.credentials.identity();
      const token = await this.options.credentials.token(endpoint.url);
      if (attempt !== this.#attempt) return;
      this.#client = this.#createClient(attempt, endpoint, identity, token);
      this.#client.start();
    } catch (error) {
      if (attempt === this.#attempt) this.#fail(errorText(error));
    }
  }

  disconnect(): void {
    this.#stopClient();
    this.#secret = undefined;
    this.#setStatus({ state: "disconnected" });
  }

  #createClient(
    attempt: number,
    endpoint: Endpoint,
    identity: Awaited<ReturnType<CredentialStore["identity"]>>,
    storedToken: DeviceToken | undefined,
  ): GatewayClient {
    const { credentials } = this.options;
    let token = storedToken;
    let saving: Promise<void> = Promise.resolve();
    const isCurrent = () => attempt === this.#attempt;
    return new GatewayClient({
      url: endpoint.url,
      tlsFingerprint: endpoint.tlsFingerprint,
      token: this.#secret?.kind === "token" ? this.#secret.value : undefined,
      password: this.#secret?.kind === "password" ? this.#secret.value : undefined,
      clientName: GATEWAY_CLIENT_NAMES.GATEWAY_CLIENT,
      clientDisplayName: "VS Code",
      clientVersion: this.options.clientVersion,
      mode: GATEWAY_CLIENT_MODES.UI,
      role: "operator",
      scopes: [...REQUESTED_SCOPES],
      caps: CLIENT_CAPS,
      minProtocol: PROTOCOL_VERSION,
      maxProtocol: PROTOCOL_VERSION,
      deviceIdentity: identity,
      hostDeps: {
        signDevicePayload,
        publicKeyRawBase64UrlFromPem: rawPublicKey,
        loadDeviceAuthToken: () => token ?? null,
        storeDeviceAuthToken: ({ token: value, scopes, role }) => {
          if (role !== "operator" || !isCurrent()) return;
          token = { token: value, scopes };
          saving = credentials.saveToken(endpoint.url, identity.deviceId, token);
          saving.catch(() => undefined);
        },
        clearDeviceAuthToken: () => {
          if (!token || !isCurrent()) return;
          const rejected = token.token;
          token = undefined;
          credentials.clearToken(endpoint.url, rejected).catch(() => undefined);
        },
      },
      onHelloOk: (hello) => {
        if (!isCurrent()) return;
        saving.then(
          () => {
            if (isCurrent()) this.#accept(hello, token !== undefined);
          },
          () => {
            if (isCurrent()) this.#fail("VS Code could not save the device token in SecretStorage.");
          },
        );
      },
      onConnectError: (error) => {
        if (!isCurrent()) return;
        this.#setStatus(describeConnectError(error, identity.deviceId));
      },
      onReconnectPaused: ({ reason }) => {
        if (!isCurrent()) return;
        if (this.status.state === "credentials") this.#secret = undefined;
        if (this.status.state === "credentials" || this.status.state === "pairing") {
          this.#stopClient();
        } else {
          this.#fail(this.status.state === "connecting" && this.status.detail ? this.status.detail : reason);
        }
      },
      onClose: () => {
        if (isCurrent() && this.status.state === "connected") {
          this.#setStatus({ state: "connecting", detail: "Connection lost. Reconnecting." });
        }
      },
      onEvent: ({ event, payload }) => {
        if (isCurrent()) this.options.onEvent(event, payload);
      },
      onGap: () => {
        if (isCurrent()) void this.connect();
      },
    });
  }

  #accept(hello: unknown, hasDeviceToken: boolean): void {
    const granted = asRecord(asRecord(hello).auth).scopes;
    const missing = REQUESTED_SCOPES.filter((scope) => !hasScope(granted, scope));
    if (missing.length > 0) {
      this.#fail(`This device is missing ${missing.join(" and ")}. Approve the scopes on the Gateway, then connect again.`);
      return;
    }
    if (this.#secret && hasDeviceToken) {
      this.#secret = undefined;
      void this.connect();
      return;
    }
    const version = asText(asRecord(asRecord(hello).server).version) ?? "unknown";
    this.#setStatus({ state: "connected", detail: `OpenClaw ${version}` });
    this.options.onReady(hello);
  }

  #fail(detail: string): void {
    this.#stopClient();
    this.#secret = undefined;
    this.#setStatus({ state: "error", detail });
  }

  #stopClient(): void {
    this.#attempt += 1;
    this.#client?.stop();
    this.#client = undefined;
  }

  #setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.options.onStatus(status);
  }
}

function hasScope(granted: unknown, scope: string): boolean {
  if (!Array.isArray(granted)) return false;
  if (granted.includes(scope) || granted.includes("operator.admin")) return true;
  return scope === "operator.read" && granted.includes("operator.write");
}

function describeConnectError(error: Error, deviceId: string): ConnectionStatus {
  const details = "details" in error ? error.details : undefined;
  const requestId = readPairingConnectErrorDetails(details)?.requestId;
  if (requestId && /^[\w-]{1,128}$/.test(requestId)) return { state: "pairing", requestId, deviceId };
  switch (readConnectErrorDetailCode(details)) {
    case "AUTH_TOKEN_MISSING":
      return { state: "credentials", kind: "token", detail: "This Gateway needs its shared token once to pair this device." };
    case "AUTH_TOKEN_MISMATCH":
      return { state: "credentials", kind: "token", detail: "The Gateway rejected that token." };
    case "AUTH_PASSWORD_MISSING":
      return { state: "credentials", kind: "password", detail: "This Gateway needs its password once to pair this device." };
    case "AUTH_PASSWORD_MISMATCH":
      return { state: "credentials", kind: "password", detail: "The Gateway rejected that password." };
    default:
      return { state: "connecting", detail: error.message };
  }
}
