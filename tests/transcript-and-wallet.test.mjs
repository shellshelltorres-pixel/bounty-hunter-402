import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportAntigravityTranscript } from "../src/transcript-exporter.mjs";
import {
  encodeBase58,
  initOperationalSolanaKeypair,
} from "../src/wallet-ops.mjs";

test("exportAntigravityTranscript preserves authentic usage/timestamps and scrubs secrets & paths", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bh402-transcript-"));
  try {
    const inputPath = path.join(tmpDir, "session.jsonl");
    const outputPath = path.join(tmpDir, "out", "clean.json");
    const dummyToken = "gh" + "p_" + "Z".repeat(24);
    const dummyApiKey = "af" + "_" + "secretkeyvalue123456";
    const dummyHome = "/home/" + "codespace/.gemini/logs";

    const lines = [
      JSON.stringify({
        step_index: 0,
        source: "user",
        type: "user",
        created_at: "2026-12-01T20:00:00.000Z",
        content: `Run task in /workspaces/my-bounty-repo with ${dummyToken}`,
      }),
      JSON.stringify({
        step_index: 1,
        source: "assistant",
        type: "assistant",
        created_at: "2026-12-01T20:00:05.000Z",
        model: "gemini-2.5-pro",
        input_tokens: 1200,
        cache_read_tokens: 400,
        output_tokens: 350,
        thinking: `Checked ${dummyHome} using Bearer my-secret-bearer-token`,
        tool_calls: [{ command: `curl -H "x-api-key: ${dummyApiKey}"` }],
      }),
      JSON.stringify({
        step_index: 2,
        source: "assistant",
        type: "assistant",
        model: "gemini-2.5-pro",
        input_tokens: 100,
        output_tokens: 50,
        content: "Missing timestamp check",
      }),
    ];

    fs.writeFileSync(inputPath, lines.join("\n") + "\n", "utf8");
    const stats = exportAntigravityTranscript(inputPath, outputPath);

    assert.equal(stats.totalRecords, 3);
    assert.equal(stats.assistantRecords, 2);
    assert.equal(stats.missingTimestampCount, 1);
    assert.equal(stats.inputTokensTotal, 1300);
    assert.equal(stats.cacheReadTokensTotal, 400);
    assert.equal(stats.outputTokensTotal, 400);
    assert.ok(stats.redactionsCount >= 3);
    assert.equal(stats.warnings.length, 1);

    const exported = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    const serialized = JSON.stringify(exported);
    assert.ok(!serialized.includes(dummyToken));
    assert.ok(!serialized.includes(dummyApiKey));
    assert.ok(!serialized.includes("my-secret-bearer-token"));
    assert.ok(!serialized.includes("my-bounty-repo"));
    assert.ok(serialized.includes("<workspace>"));
    assert.ok(serialized.includes("<home>"));
    assert.ok(serialized.includes("[REDACTED]"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("exportAntigravityTranscript supports makefun OpenAI format without thinking or fabricated usage", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bh402-mf-transcript-"));
  try {
    const inputPath = path.join(tmpDir, "session.jsonl");
    const outputPath = path.join(tmpDir, "makefun-session.json");
    const dummyToken = "af" + "_" + "secretkeyvalue123456";

    const lines = [
      JSON.stringify({
        step_index: 0,
        source: "user",
        type: "user",
        created_at: "2026-12-01T21:00:00.000Z",
        content: "Build /workspaces/tiny-app safely",
      }),
      JSON.stringify({
        step_index: 1,
        source: "assistant",
        type: "assistant",
        created_at: "2026-12-01T21:00:08.000Z",
        model: "gemini-2.5-pro",
        input_tokens: 900,
        cache_read_tokens: 200,
        output_tokens: 150,
        thinking: "Internal chain of thought must be omitted",
        tool_calls: [{ command: `echo ${dummyToken}` }],
        content: "Done writing main.ts",
      }),
      JSON.stringify({
        step_index: 2,
        source: "assistant",
        type: "assistant",
        model: "gemini-2.5-pro",
        input_tokens: 50,
        output_tokens: 10,
        content: "No timestamp record",
      }),
    ];

    fs.writeFileSync(inputPath, lines.join("\n") + "\n", "utf8");
    exportAntigravityTranscript(inputPath, outputPath, { format: "makefun" });

    const exported = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    assert.equal(exported.format, "makefun-openai-session/v1");
    assert.equal(exported.harness, "antigravity-cli");
    assert.equal(exported.model, "gemini-2.5-pro");
    assert.equal(exported.messages.length, 3);

    const [userMsg, assistantMsg, undatedAssistantMsg] = exported.messages;
    assert.equal(userMsg.role, "user");
    assert.equal(userMsg.timestamp, "2026-12-01T21:00:00.000Z");
    assert.ok(userMsg.content.includes("<workspace>"));

    assert.equal(assistantMsg.role, "assistant");
    assert.equal(assistantMsg.thinking, undefined);
    assert.equal(assistantMsg.timestamp, "2026-12-01T21:00:08.000Z");
    assert.deepEqual(assistantMsg.usage, {
      prompt_tokens: 900,
      completion_tokens: 150,
      cached_tokens: 200,
    });
    assert.equal(assistantMsg.tool_calls[0].command, "echo [REDACTED]");

    assert.equal(undatedAssistantMsg.role, "assistant");
    assert.equal(undatedAssistantMsg.timestamp, undefined);
    assert.equal(undatedAssistantMsg.usage, undefined);

    const serialized = JSON.stringify(exported);
    assert.ok(!serialized.includes("Internal chain of thought"));
    assert.ok(!serialized.includes(dummyToken));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("initOperationalSolanaKeypair writes 64-byte mode 0600 keypair outside git repos and refuses overwrite", () => {
  assert.equal(encodeBase58(Uint8Array.from([0, 0, 1])), "112");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bh402-wallet-"));
  try {
    const keypairPath = path.join(tmpDir, "ops", "makefun-keypair.json");
    const result = initOperationalSolanaKeypair(keypairPath);

    assert.match(result.publicKeyBase58, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    assert.equal(result.keypairPath, keypairPath);

    const rawBytes = JSON.parse(fs.readFileSync(keypairPath, "utf8"));
    assert.equal(Array.isArray(rawBytes), true);
    assert.equal(rawBytes.length, 64);
    assert.ok(rawBytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255));

    const mode = fs.statSync(keypairPath).mode & 0o777;
    assert.equal(mode, 0o600);

    assert.throws(() => initOperationalSolanaKeypair(keypairPath));

    const fakeRepoDir = path.join(tmpDir, "fake-repo");
    fs.mkdirSync(path.join(fakeRepoDir, ".git"), { recursive: true });
    assert.throws(
      () => initOperationalSolanaKeypair(path.join(fakeRepoDir, "kp.json")),
      /git repository/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
