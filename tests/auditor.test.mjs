import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { auditDirectory } from "../src/auditor.mjs";

test("auditDirectory passes clean projects and flags secrets, forbidden files, and isolation leaks", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bh402-audit-"));
  try {
    const cleanFile = path.join(tmpDir, "index.mjs");
    fs.writeFileSync(cleanFile, "export const ok = true;\n", "utf8");

    const cleanReport = auditDirectory(tmpDir);
    assert.equal(cleanReport.passed, true);
    assert.equal(cleanReport.findings.length, 0);

    fs.writeFileSync(path.join(tmpDir, ".env"), "SECRET=1\n", "utf8");
    fs.writeFileSync(path.join(tmpDir, "makefun-keypair.json"), "[]\n", "utf8");

    const dummyPat = "gh" + "p_" + "A".repeat(24);
    const dummyEvmKey = "private" + "_key=0x" + "ab".repeat(32);
    const dummySolArray = JSON.stringify(
      Array.from({ length: 64 }, (_, i) => i + 1)
    );
    const dummyIsolation = "Farol-" + "cripto-copia_BACKUP_v2";

    fs.writeFileSync(
      path.join(tmpDir, "leaky.txt"),
      [
        `token=${dummyPat}`,
        dummyEvmKey,
        dummySolArray,
        `ref=${dummyIsolation}`,
      ].join("\n"),
      "utf8"
    );

    const dirtyReport = auditDirectory(tmpDir);
    assert.equal(dirtyReport.passed, false);
    const rules = new Set(dirtyReport.findings.map((f) => f.rule));
    assert.ok(rules.has("forbidden_env_file"));
    assert.ok(rules.has("forbidden_keypair_file"));
    assert.ok(rules.has("github_token_leak"));
    assert.ok(rules.has("evm_private_key_leak"));
    assert.ok(rules.has("solana_keypair_array_leak"));
    assert.ok(rules.has("isolation_boundary_leak"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
