import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeMessage, formatContext } from "../src/context.js";
import { readViewMessage } from "../src/messages.js";

describe("editor context", () => {
  it("labels the source and fences the exact text", () => {
    const formatted = formatContext({
      path: "src/app.ts",
      languageId: "typescript",
      text: "const fence = ```;",
      lines: { start: 4, end: 6 },
    });
    assert.equal(formatted.label, "src/app.ts:4-6");
    assert.match(formatted.block, /^Context from src\/app\.ts:4-6\n````typescript\n/);
    assert.match(formatted.block, /const fence = ```;/);
  });

  it("refuses empty or oversized attachments", () => {
    assert.throws(() => formatContext({ path: "a.ts", languageId: "typescript", text: "  \n" }), /no text/);
    assert.throws(
      () => formatContext({ path: "a.ts", languageId: "typescript", text: "x".repeat(100_001) }),
      /limit/,
    );
  });

  it("sends the draft and the visible attachments together", () => {
    assert.equal(composeMessage("  hello  ", ["Context from a.ts\n```\nhi\n```"]), "hello\n\nContext from a.ts\n```\nhi\n```");
  });
});

describe("readViewMessage", () => {
  it("accepts known actions and drops anything else", () => {
    assert.deepEqual(readViewMessage({ type: "connect" }), { type: "connect" });
    assert.deepEqual(readViewMessage({ type: "send", text: "hi" }), { type: "send", text: "hi" });
    assert.equal(readViewMessage({ type: "send", text: 1 }), undefined);
    assert.equal(readViewMessage({ type: "eval", text: "no" }), undefined);
    assert.equal(readViewMessage({ type: "select", id: "" }), undefined);
  });
});
