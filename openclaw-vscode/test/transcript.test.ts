import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Transcript } from "../src/transcript.js";

describe("Transcript", () => {
  it("replaces history and drops a pending send once the Gateway stores it", () => {
    const transcript = new Transcript();
    transcript.pending.set("send-1", { id: "send-1", text: "hello", state: "sent" });
    transcript.applyHistory(
      {
        sessionId: "session-1",
        messages: [
          { role: "user", content: "hello", __openclaw: { id: "u1", idempotencyKey: "send-1:user" } },
          { role: "assistant", content: [{ type: "text", text: "hi" }], __openclaw: { id: "a1", runId: "send-1" } },
        ],
      },
      [],
    );
    assert.equal(transcript.pending.size, 0);
    assert.deepEqual(
      transcript.rows().map((row) => [row.role, row.text]),
      [
        ["user", "hello"],
        ["assistant", "hi"],
      ],
    );
  });

  it("ignores replayed stream events and does not duplicate a finished reply", () => {
    const transcript = new Transcript();
    assert.equal(
      transcript.applyChatEvent({
        runId: "run-1",
        seq: 1,
        state: "delta",
        deltaText: "Hel",
        message: { role: "assistant", content: [{ type: "text", text: "Hel" }] },
      }),
      false,
    );
    assert.equal(transcript.applyChatEvent({ runId: "run-1", seq: 1, state: "delta", deltaText: "Hel" }), false);
    assert.equal(transcript.applyChatEvent({ runId: "run-1", seq: 2, state: "delta", deltaText: "lo" }), false);
    assert.equal(transcript.rows().at(-1)?.text, "Hello");
    assert.equal(transcript.applyChatEvent({ runId: "run-1", seq: 3, state: "final" }), true);
    transcript.applyHistory(
      {
        sessionId: "session-1",
        messages: [{ role: "assistant", content: "Hello", __openclaw: { id: "a1", runId: "run-1" } }],
      },
      ["run-1"],
    );
    assert.deepEqual(
      transcript.rows().map((row) => row.text),
      ["Hello"],
    );
  });

  it("keeps an in-flight reply from history when no live text has arrived", () => {
    const transcript = new Transcript();
    transcript.applyHistory({ sessionId: "session-1", messages: [], inFlightRun: { runId: "run-2", text: "partial" } }, []);
    assert.equal(transcript.rows()[0]?.text, "partial");
    assert.equal(transcript.rows()[0]?.state, "streaming");
  });
});
