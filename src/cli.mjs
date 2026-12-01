import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { auditDirectory } from "./auditor.mjs";
import { formatMarkdownReport, runRadarScan } from "./radar.mjs";
import { exportAntigravityTranscript } from "./transcript-exporter.mjs";
import { initOperationalSolanaKeypair } from "./wallet-ops.mjs";

function printHelp() {
  console.log(`bounty-hunter-402 CLI

Usage:
  node src/cli.mjs scan [--chain all|base|solana] [--format md|json] [--out FILE] [--allow-entry-fee]
  node src/cli.mjs audit [DIR]
  node src/cli.mjs export-transcript [--format antigravity|makefun] <input.jsonl> <output.json>
  node src/cli.mjs wallet-init-solana [--out PATH]
  node src/cli.mjs --help
`);
}

function parseFlags(args) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === "--allow-entry-fee" || token === "--help" || token === "-h") {
      flags[token.replace(/^--/, "")] = true;
    } else if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error(`Missing value for --${key}`);
      }
      flags[key] = next;
      i += 1;
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

async function handleScan(args) {
  const { flags } = parseFlags(args);
  const chain = (flags.chain || "all").toLowerCase();
  const format = (flags.format || "md").toLowerCase();
  const maxEntryFeeUsd = flags["allow-entry-fee"] ? 1 : 0;

  if (!["all", "base", "solana"].includes(chain)) {
    throw new Error(`Invalid --chain "${chain}". Expected: all | base | solana`);
  }
  if (!["md", "json"].includes(format)) {
    throw new Error(`Invalid --format "${format}". Expected: md | json`);
  }

  const scanResult = await runRadarScan({ chain, maxEntryFeeUsd });
  const outputText =
    format === "json"
      ? JSON.stringify(scanResult, null, 2)
      : formatMarkdownReport(scanResult);

  if (flags.out) {
    const resolvedOut = path.resolve(flags.out);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, outputText + "\n", "utf8");
  }

  console.log(outputText);
}

function handleAudit(args) {
  const { positionals } = parseFlags(args);
  const targetDir = path.resolve(positionals[0] || ".");
  const report = auditDirectory(targetDir);
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    process.exitCode = 1;
  }
}

function handleExportTranscript(args) {
  const { flags, positionals } = parseFlags(args);
  if (positionals.length < 2) {
    throw new Error(
      "Usage: export-transcript [--format antigravity|makefun] <input.jsonl> <output.json>"
    );
  }
  const format = (flags.format || "antigravity").toLowerCase();
  if (!["antigravity", "makefun"].includes(format)) {
    throw new Error(
      `Invalid --format "${format}". Expected: antigravity | makefun`
    );
  }
  const stats = exportAntigravityTranscript(positionals[0], positionals[1], {
    format,
  });
  console.log(
    JSON.stringify({ outputPath: path.resolve(positionals[1]), format, stats }, null, 2)
  );
}

function handleWalletInitSolana(args) {
  const { flags } = parseFlags(args);
  const defaultOut = path.join(
    os.homedir(),
    ".bounty-hunter-402",
    "makefun-keypair.json"
  );
  const result = initOperationalSolanaKeypair(flags.out || defaultOut);
  console.log(JSON.stringify(result, null, 2));
}

async function main() {
  const [, , subcommand, ...rest] = process.argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    printHelp();
    return;
  }

  switch (subcommand) {
    case "scan":
      await handleScan(rest);
      break;
    case "audit":
      handleAudit(rest);
      break;
    case "export-transcript":
      handleExportTranscript(rest);
      break;
    case "wallet-init-solana":
      handleWalletInitSolana(rest);
      break;
    default:
      printHelp();
      throw new Error(`Unknown command: ${subcommand}`);
  }
}

main().catch((err) => {
  console.error(`[bounty-hunter-402] Error: ${err.message}`);
  process.exitCode = 1;
});
