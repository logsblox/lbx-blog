import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CREDENTIALS_KEY, CredentialStore, rawPublicKey, signDevicePayload, type SecretStore } from "../src/credentials.js";
import { createPublicKey, verify } from "node:crypto";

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

describe("CredentialStore", () => {
  it("creates one identity and keeps tokens out of other stores", async () => {
    const secrets = new MemorySecrets();
    const store = new CredentialStore(secrets);
    const first = await store.identity();
    const second = await store.identity();
    assert.equal(first.deviceId, second.deviceId);
    assert.match(first.deviceId, /^[0-9a-f]{64}$/);
    await store.saveToken("ws://127.0.0.1:18789/", first.deviceId, {
      token: "device-token",
      scopes: ["operator.read", "operator.write"],
    });
    assert.equal((await store.token("ws://127.0.0.1:18789/"))?.token, "device-token");
    assert.equal(await store.token("wss://other.example/"), undefined);
    const saved = secrets.values.get(CREDENTIALS_KEY) ?? "";
    assert.equal(saved.includes("device-token"), true);
    await store.clearToken("ws://127.0.0.1:18789/", "other-token");
    assert.equal((await store.token("ws://127.0.0.1:18789/"))?.token, "device-token");
    await store.clearToken("ws://127.0.0.1:18789/", "device-token");
    assert.equal(await store.token("ws://127.0.0.1:18789/"), undefined);
    assert.equal(await store.forget(), first.deviceId);
    assert.equal(secrets.values.has(CREDENTIALS_KEY), false);
  });

  it("signs the device payload with the stored key", async () => {
    const identity = await new CredentialStore(new MemorySecrets()).identity();
    const payload = "v3|device|gateway-client|ui|operator|operator.read|1|token|nonce|linux|";
    const signature = signDevicePayload(identity.privateKeyPem, payload);
    const key = createPublicKey(identity.publicKeyPem);
    assert.equal(verify(null, Buffer.from(payload), key, Buffer.from(signature, "base64url")), true);
    assert.equal(rawPublicKey(identity.publicKeyPem).length > 0, true);
  });
});
