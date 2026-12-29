import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEndpoint } from "../src/endpoint.js";

describe("parseEndpoint", () => {
  it("accepts loopback ws and remote wss", () => {
    assert.equal(parseEndpoint("ws://127.0.0.1:18789").url, "ws://127.0.0.1:18789/");
    assert.equal(parseEndpoint("ws://localhost:18789").url, "ws://localhost:18789/");
    assert.equal(parseEndpoint("wss://gateway.example:443").url, "wss://gateway.example/");
  });

  it("rejects remote plaintext, credentials, and a fingerprint on ws", () => {
    assert.throws(() => parseEndpoint("ws://192.168.1.10:18789"), /wss/);
    assert.throws(() => parseEndpoint("ws://user:secret@127.0.0.1:18789"), /credentials/);
    assert.throws(() => parseEndpoint("ws://127.0.0.1:18789?token=abc"), /credentials/);
    assert.throws(() => parseEndpoint("https://127.0.0.1:18789"), /ws:\/\//);
    assert.throws(() => parseEndpoint("wss://gateway.example", "not-a-fingerprint"), /SHA-256/);
    assert.throws(() => parseEndpoint("ws://127.0.0.1:18789", "a".repeat(64)), /wss/);
  });

  it("normalizes a SHA-256 fingerprint", () => {
    const hex = "ab".repeat(32);
    const colon = hex.match(/../g)?.join(":") ?? "";
    assert.equal(parseEndpoint("wss://gateway.example", `sha256:${colon}`).tlsFingerprint, hex);
  });
});
