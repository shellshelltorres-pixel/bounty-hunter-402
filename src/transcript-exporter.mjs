import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRUB_PATTERNS = [
  new RegExp(
    "\\b(?:gh" +
      "p_[A-Za-z0-9]{12,}|github_" +
      "pat_[A-Za-z0-9_]{12,}|gh" +
      "o_[A-Za-z0-9]{12,})\\b",
    "g"
  ),
  new RegExp(
    "\\b(?:af" +
      "_[A-Za-z0-9_-]{12,}|sk" +
      "-[A-Za-z0-9]{16,}|AI" +
      "za[0-9A-Za-z_-]{35})\\b",
    "g"
  ),
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi,
  /\b0x[a-fA-F0-9]{64}\b/g,
  /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/g,
];

function scrubString(text, extraPathReplacements, counter) {
  let result = text;

  for (const { pattern, replacement } of extraPathReplacements) {
    const next = result.replace(pattern, replacement);
    if (next !== result) {
      result = next;
    }
  }

  for (const pattern of SCRUB_PATTERNS) {
    result = result.replace(pattern, () => {
      counter.redactions += 1;
      return "[REDACTED]";
    });
  }

  return result;
}

function scrubValue(value, extraPathReplacements, counter) {
  if (typeof value === "string") {
    return scrubString(value, extraPathReplacements, counter);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item, extraPathReplacements, counter));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = scrubValue(v, extraPathReplacements, counter);
    }
    return out;
  }
  return value;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveOpenAiRole(record, isAssistant) {
  if (isAssistant) {
    return "assistant";
  }
  if (
    record.source === "tool" ||
    record.type === "tool" ||
    record.type === "tool_result"
  ) {
    return "tool";
  }
  return "user";
}

function toMakeFunOpenAiMessage(sanitized, rawRecord, isAssistant) {
  const role = resolveOpenAiRole(rawRecord, isAssistant);
  const message = { role };

  if (rawRecord.created_at) {
    message.timestamp = rawRecord.created_at;
  }

  if (sanitized.content !== undefined) {
    message.content =
      typeof sanitized.content === "string"
        ? sanitized.content
        : JSON.stringify(sanitized.content);
  }

  if (role === "assistant") {
    if (sanitized.tool_calls !== undefined) {
      message.tool_calls = sanitized.tool_calls;
    }
    const hasProviderUsage =
      typeof rawRecord.input_tokens === "number" ||
      typeof rawRecord.output_tokens === "number";
    if (rawRecord.created_at && hasProviderUsage) {
      message.usage = {
        prompt_tokens:
          typeof rawRecord.input_tokens === "number" ? rawRecord.input_tokens : 0,
        completion_tokens:
          typeof rawRecord.output_tokens === "number"
            ? rawRecord.output_tokens
            : 0,
        ...(typeof rawRecord.cache_read_tokens === "number"
          ? { cached_tokens: rawRecord.cache_read_tokens }
          : {}),
      };
    }
  }

  return message;
}

/**
 * Exports an Antigravity JSONL transcript file to a sanitized, structured JSON bundle,
 * preserving authentic timestamps and token usage while redacting secrets and local paths.
 *
 * @param {string} inputPath Path to source JSONL transcript.
 * @param {string} outputPath Destination JSON file path.
 * @param {Record<string, any>} [options] Optional format (`antigravity` | `makefun`) and path scrubbers (`workspaceRoot`, `homeDir`).
 * @returns {Record<string, any>} Export statistics and warnings.
 */
export function exportAntigravityTranscript(inputPath, outputPath, options = {}) {
  const format = (options.format || "antigravity").toLowerCase();
  if (!["antigravity", "makefun"].includes(format)) {
    throw new Error(
      `Invalid export format "${format}". Expected: antigravity | makefun`
    );
  }

  const resolvedInput = path.resolve(inputPath);
  const resolvedOutput = path.resolve(outputPath);

  if (!fs.existsSync(resolvedInput)) {
    throw new Error(`Transcript input does not exist: ${resolvedInput}`);
  }

  const rawText = fs.readFileSync(resolvedInput, "utf8");
  const lines = rawText.split(/\r?\n/).filter((line) => line.trim().length > 0);

  const extraPathReplacements = [];
  if (options.workspaceRoot) {
    extraPathReplacements.push({
      pattern: new RegExp(escapeRegExp(options.workspaceRoot), "g"),
      replacement: "<workspace>",
    });
  }
  extraPathReplacements.push({
    pattern: /\/workspaces\/[A-Za-z0-9._-]+/g,
    replacement: "<workspace>",
  });
  const homeDir = options.homeDir || os.homedir();
  if (homeDir) {
    extraPathReplacements.push({
      pattern: new RegExp(escapeRegExp(homeDir), "g"),
      replacement: "<home>",
    });
  }
  extraPathReplacements.push({
    pattern: /\/home\/[A-Za-z0-9._-]+/g,
    replacement: "<home>",
  });

  const counter = { redactions: 0 };
  const messages = [];
  let detectedModel = null;
  let assistantRecords = 0;
  let missingTimestampCount = 0;
  let inputTokensTotal = 0;
  let outputTokensTotal = 0;
  let cacheReadTokensTotal = 0;

  for (const line of lines) {
    const record = JSON.parse(line);
    const isAssistant =
      record.source === "assistant" ||
      record.type === "assistant" ||
      record.model !== undefined ||
      Array.isArray(record.tool_calls);

    if (isAssistant) {
      assistantRecords += 1;
      if (!detectedModel && record.model) {
        detectedModel = String(record.model);
      }
      if (!record.created_at) {
        missingTimestampCount += 1;
      }
    }

    if (typeof record.input_tokens === "number") {
      inputTokensTotal += record.input_tokens;
    }
    if (typeof record.output_tokens === "number") {
      outputTokensTotal += record.output_tokens;
    }
    if (typeof record.cache_read_tokens === "number") {
      cacheReadTokensTotal += record.cache_read_tokens;
    }

    const sanitized = {};
    for (const field of [
      "step_index",
      "source",
      "type",
      "status",
      "created_at",
      "model",
      "input_tokens",
      "cache_read_tokens",
      "output_tokens",
    ]) {
      if (record[field] !== undefined) {
        sanitized[field] = record[field];
      }
    }

    if (record.thinking !== undefined && format !== "makefun") {
      sanitized.thinking = scrubValue(
        record.thinking,
        extraPathReplacements,
        counter
      );
    }
    if (record.tool_calls !== undefined) {
      sanitized.tool_calls = scrubValue(
        record.tool_calls,
        extraPathReplacements,
        counter
      );
    }
    if (record.content !== undefined) {
      sanitized.content = scrubValue(
        record.content,
        extraPathReplacements,
        counter
      );
    }

    messages.push(
      format === "makefun"
        ? toMakeFunOpenAiMessage(sanitized, record, isAssistant)
        : sanitized
    );
  }

  const warnings = [];
  if (missingTimestampCount > 0) {
    warnings.push(
      `${missingTimestampCount} assistant/tool record(s) missing created_at timestamp (may fail thinking_wellformed checks).`
    );
  }

  const stats = {
    totalRecords: messages.length,
    assistantRecords,
    missingTimestampCount,
    redactionsCount: counter.redactions,
    inputTokensTotal,
    outputTokensTotal,
    cacheReadTokensTotal,
    warnings,
  };

  const payload =
    format === "makefun"
      ? {
          format: "makefun-openai-session/v1",
          harness: "antigravity-cli",
          model: detectedModel,
          exported_at: new Date().toISOString(),
          stats,
          messages,
        }
      : {
          format: "antigravity-scrubbed-session/v1",
          exported_at: new Date().toISOString(),
          stats,
          messages,
        };

  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true });
  fs.writeFileSync(resolvedOutput, JSON.stringify(payload, null, 2), "utf8");

  return stats;
}
