import fs from "node:fs";
import path from "node:path";

const MAX_SCAN_FILE_BYTES = 2 * 1024 * 1024;
const SKIP_DIRS = new Set([".git", "node_modules"]);

const FORBIDDEN_FILE_RULES = [
  { rule: "forbidden_env_file", test: (name) => name === ".env" || /^\.env\..+$/i.test(name) },
  { rule: "forbidden_keypair_file", test: (name) => /keypair.*\.json$/i.test(name) },
  { rule: "forbidden_private_key_ext", test: (name) => /\.(pem|key)$/i.test(name) },
  {
    rule: "forbidden_credential_file",
    test: (name) =>
      name === "id_rsa" || name === "credentials" || name === "credentials.json",
  },
];

// Split literals avoid triggering self-matches when auditing bounty-hunter-402 itself.
const CONTENT_RULES = [
  {
    rule: "github_token_leak",
    regex: new RegExp(
      "\\b(?:gh" +
        "p_[A-Za-z0-9]{20,}|github_" +
        "pat_[A-Za-z0-9_]{20,}|gh" +
        "o_[A-Za-z0-9]{20,})\\b"
    ),
  },
  {
    rule: "api_key_leak",
    regex: new RegExp(
      "\\b(?:af" +
        "_[A-Za-z0-9_-]{16,}|sk" +
        "-[A-Za-z0-9]{20,}|AI" +
        "za[0-9A-Za-z_-]{35})\\b"
    ),
  },
  {
    rule: "evm_private_key_leak",
    regex: new RegExp(
      "(?:private[_-]?key|PRIVATE_KEY)\\s*[:=]\\s*[\"']?0x[a-fA-F0-9]{64}[\"']?"
    ),
  },
  {
    rule: "solana_keypair_array_leak",
    regex: new RegExp("\\[\\s*(?:\\d{1,3}\\s*,\\s*){63}\\d{1,3}\\s*\\]"),
  },
  {
    rule: "seed_mnemonic_leak",
    regex: new RegExp(
      "(?:seed|mnemonic|recovery)\\s*(?:phrase)?\\s*[:=]\\s*[\"']?(?:[a-z]+\\s+){11,23}[a-z]+[\"']?",
      "i"
    ),
  },
  {
    rule: "isolation_boundary_leak",
    regex: new RegExp(
      [
        "Farol-" + "cripto-copia_BACKUP_v2",
        "farol_" + "m4_vps",
        "paper_" + "trader\\.py",
        "toto_" + "crypto_engine",
      ].join("|")
    ),
  },
  {
    rule: "local_host_secret_path_leak",
    regex: new RegExp(
      "/home/" + "codespace/(?:\\.gemini|\\.config|\\.makefun)"
    ),
  },
];

function collectFiles(rootDir, currentDir, output) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }
      collectFiles(rootDir, fullPath, output);
    } else if (entry.isFile()) {
      output.push({
        fullPath,
        relPath: path.relative(rootDir, fullPath),
        name: entry.name,
      });
    }
  }
}

/**
 * Audits a directory before git commit, PR creation, or bounty submission
 * to ensure zero leaked credentials, private keys, or unrelated repo references.
 *
 * @param {string} targetDir Directory path to scan recursively.
 * @returns {{ passed: boolean, filesScanned: number, findings: Array<{ type: string, rule: string, file: string, line: number | null }> }}
 */
export function auditDirectory(targetDir) {
  const rootDir = path.resolve(targetDir);
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Target directory does not exist: ${rootDir}`);
  }

  const files = [];
  collectFiles(rootDir, rootDir, files);

  const findings = [];
  let filesScanned = 0;

  for (const file of files) {
    for (const rule of FORBIDDEN_FILE_RULES) {
      if (rule.test(file.name)) {
        findings.push({
          type: "forbidden_file",
          rule: rule.rule,
          file: file.relPath,
          line: null,
        });
      }
    }

    const stat = fs.statSync(file.fullPath);
    if (stat.size > MAX_SCAN_FILE_BYTES) {
      continue;
    }

    const buf = fs.readFileSync(file.fullPath);
    if (buf.includes(0)) {
      continue;
    }

    filesScanned += 1;
    const text = buf.toString("utf8");
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      for (const contentRule of CONTENT_RULES) {
        if (contentRule.regex.test(lineText)) {
          findings.push({
            type: "secret_pattern",
            rule: contentRule.rule,
            file: file.relPath,
            line: i + 1,
          });
        }
      }
    }
  }

  return {
    passed: findings.length === 0,
    filesScanned,
    findings,
  };
}
