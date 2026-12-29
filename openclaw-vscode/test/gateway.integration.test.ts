import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, it } from "node:test";
import { ChatController } from "../src/chat.js";
import { CredentialStore, type SecretStore } from "../src/credentials.js";
import { GatewayConnection } from "../src/gateway.js";

const execFileAsync = promisify(execFile);
const gatewayUrl = process.env.OPENCLAW_TEST_GATEWAY_URL;
const gatewayToken = process.env.OPENCLAW_TEST_GATEWAY_TOKEN;
const openclawBin = process.env.OPENCLAW_TEST_BIN;

class MemorySecrets implements SecretStore {
  readonly values = new Map<string, string>();
  get(key: string): string | undefined {
    return this.values.get(key);
  }
  store(key: string, value: string): void {
    this.values.set(key, value);
  }
  delete(key: string): void {
    this.values.delete(key);
  }
}

describe("Gateway integration", { skip: !gatewayUrl || !gatewayToken || !openclawBin }, () => {
  it("pairs, chats, and reloads history without duplicating a resent message", async () => {
    const credentials = new CredentialStore(new MemorySecrets());
    const connection = new GatewayConnection({
      credentials,
      clientVersion: "0.1.0",
      endpoint: () => ({ url: gatewayUrl! }),
      onStatus: () => undefined,
      onReady: () => undefined,
      onEvent: (event, payload) => chat.handleEvent(event, payload),
    });
    const chat = new ChatController(
      (method, params) => connection.request(method, params),
      () => undefined,
    );

    await connection.connect({ kind: "token", value: gatewayToken! });
    await waitFor(() => connection.status.state === "pairing" || connection.status.state === "connected");
    if (connection.status.state === "pairing") {
      await execFileAsync(openclawBin!, ["devices", "approve", connection.status.requestId], {
        env: process.env,
      });
      await connection.connect({ kind: "token", value: gatewayToken! });
    }
    await waitFor(() => connection.status.state === "connected", 15_000);
    await chat.start({ snapshot: { sessionDefaults: { mainSessionKey: "agent:main:main" } } });
    await waitFor(() => chat.selected !== undefined && chat.loading === false, 15_000);

    const marker = `vscode-extension-${Date.now()}`;
    await chat.send(marker);
    await waitFor(() => chat.transcript?.rows().some((row) => row.role === "user" && row.text === marker) === true, 20_000);
    await waitFor(
      () => chat.transcript?.rows().some((row) => row.role === "assistant" && row.text.includes("Mock reply")) === true,
      20_000,
    );

    const before = chat.transcript?.rows().filter((row) => row.text === marker).length;
    connection.disconnect();
    await connection.connect();
    await waitFor(() => connection.status.state === "connected", 15_000);
    await chat.start({ snapshot: { sessionDefaults: { mainSessionKey: "agent:main:main" } } });
    await waitFor(() => chat.loading === false, 15_000);
    const after = chat.transcript?.rows().filter((row) => row.text === marker).length;
    assert.equal(before, 1);
    assert.equal(after, 1);
    connection.disconnect();
  });
});

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for the Gateway.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
