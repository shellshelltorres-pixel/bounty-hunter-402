import { DEFAULT_CONFIG } from "./config.mjs";
import { evaluateOpportunity } from "./filters.mjs";
import { fetchGithubUsdcBounties } from "./sources/github.mjs";
import { fetchMakeFun } from "./sources/makefun.mjs";
import { fetchOwockibot } from "./sources/owockibot.mjs";
import { fetchTaskBounty } from "./sources/taskbounty.mjs";

const SOURCE_DEFS = [
  { name: "make.fun", chain: "solana", fn: fetchMakeFun },
  { name: "task-bounty", chain: "base", fn: fetchTaskBounty },
  { name: "owockibot", chain: "base", fn: fetchOwockibot },
  { name: "github", chain: "multi", fn: fetchGithubUsdcBounties },
];

/**
 * Queries all configured bounty sources in parallel, evaluates filtering/scoring rules,
 * and returns a structured, ranked scan report.
 *
 * @param {Record<string, any>} [options] Scan filter and wallet options.
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<Record<string, any>>} Scan results and source telemetry.
 */
export async function runRadarScan(options = {}, fetchImpl = fetch) {
  const nowMs = options.nowMs ?? Date.now();
  const chain = (options.chain || "all").toLowerCase();
  const settled = await Promise.allSettled(
    SOURCE_DEFS.map((src) => src.fn(options, fetchImpl))
  );

  const sources = [];
  const rawOpportunities = [];

  settled.forEach((outcome, index) => {
    const def = SOURCE_DEFS[index];
    if (outcome.status === "fulfilled") {
      const result = outcome.value;
      sources.push({
        source: def.name,
        chain: result.chain || def.chain,
        ok: Boolean(result.ok),
        count: Number(result.count || 0),
        meta: result.meta || {},
      });
      if (Array.isArray(result.opportunities)) {
        rawOpportunities.push(...result.opportunities);
      }
    } else {
      sources.push({
        source: def.name,
        chain: def.chain,
        ok: false,
        count: 0,
        error: outcome.reason?.message || String(outcome.reason),
      });
    }
  });

  const eligible = [];
  const excluded = [];
  const excludedByReason = {};

  for (const opportunity of rawOpportunities) {
    const evaluation = evaluateOpportunity(opportunity, {
      ...options,
      nowMs,
      chain,
    });
    const merged = { ...opportunity, ...evaluation };

    if (evaluation.eligible) {
      eligible.push(merged);
    } else {
      excluded.push(merged);
      for (const reason of evaluation.rejectReasons) {
        excludedByReason[reason] = (excludedByReason[reason] || 0) + 1;
      }
    }
  }

  eligible.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.rewardUsd - a.rewardUsd;
  });

  return {
    scannedAt: new Date(nowMs).toISOString(),
    chain,
    wallets: {
      baseColdWallet: options.baseColdWallet || DEFAULT_CONFIG.baseColdWallet,
      solanaColdWallet:
        options.solanaColdWallet || DEFAULT_CONFIG.solanaColdWallet || null,
    },
    totals: {
      raw: rawOpportunities.length,
      eligible: eligible.length,
      excluded: excluded.length,
    },
    sources,
    excludedByReason,
    eligible,
    excluded,
  };
}

function escapeCell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function formatDeadlineHours(hoursLeft) {
  if (hoursLeft === null || hoursLeft === undefined) {
    return "aberto";
  }
  if (hoursLeft >= 48) {
    return `~${Math.round(hoursLeft / 24)}d`;
  }
  return `~${Math.round(hoursLeft)}h`;
}

/**
 * Formats a radar scan into a concise, phone-friendly Portuguese Markdown report.
 *
 * @param {Record<string, any>} scanResult Result object from runRadarScan.
 * @returns {string} Markdown report content.
 */
export function formatMarkdownReport(scanResult) {
  const lines = [];
  lines.push("# Radar de Bounties 402 — Pilar 1");
  lines.push("");
  lines.push(`- **Varredura (UTC):** ${scanResult.scannedAt}`);
  lines.push(`- **Filtro de rede:** \`${scanResult.chain}\``);
  lines.push(
    `- **Carteira fria Base:** \`${scanResult.wallets.baseColdWallet}\``
  );
  lines.push(
    `- **Carteira fria Solana:** ${
      scanResult.wallets.solanaColdWallet
        ? `\`${scanResult.wallets.solanaColdWallet}\``
        : "_não configurada_"
    }`
  );
  lines.push(
    `- **Resumo:** ${scanResult.totals.eligible} elegíveis de ${scanResult.totals.raw} analisados (${scanResult.totals.excluded} filtrados)`
  );
  lines.push("");

  lines.push("## Status das Fontes");
  lines.push("");
  lines.push("| Fonte | Rede | Status | Brutos |");
  lines.push("| --- | --- | --- | ---: |");
  for (const src of scanResult.sources) {
    const statusText = src.ok
      ? "OK"
      : `Erro (${escapeCell(src.error || "falha")})`;
    lines.push(
      `| ${src.source} | ${src.chain} | ${statusText} | ${src.count} |`
    );
  }
  lines.push("");

  lines.push("## Oportunidades Elegíveis ($0 entrada / sem KYC)");
  lines.push("");
  if (scanResult.eligible.length === 0) {
    lines.push(
      "_Nenhuma oportunidade elegível encontrada neste ciclo para o filtro atual._"
    );
  } else {
    const top = scanResult.eligible.slice(0, 20);
    lines.push(
      "| Tier | Score | Fonte | Rede | Prêmio | Vagas | Concorr. | Prazo | Título |"
    );
    lines.push(
      "| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | --- |"
    );
    for (const item of top) {
      const rewardLabel = item.rewardUsd > 0 ? `$${item.rewardUsd}` : "a definir";
      const safeTitle = escapeCell(item.title).slice(0, 64);
      const link = item.url ? `[${safeTitle}](${item.url})` : safeTitle;
      lines.push(
        `| **${item.tier}** | ${item.score.toFixed(1)} | ${item.source} | ${item.chain} | ${rewardLabel} | ${item.paidPlaces} | ${item.competitionCount} | ${formatDeadlineHours(item.hoursLeft)} | ${link} |`
      );
    }

    const hasEligibleSolana = scanResult.eligible.some(
      (item) => item.source === "make.fun"
    );
    if (hasEligibleSolana) {
      lines.push("");
      lines.push(
        "> **Nota Solana (`make.fun`):** competições sem taxa de entrada e com escrow on-chain suportam `sol_top_up` no resgate (permite sacar com **$0 SOL** inicial descontando o gás do próprio prêmio)."
      );
    }
  }
  lines.push("");

  const reasons = Object.entries(scanResult.excludedByReason || {});
  if (reasons.length > 0) {
    lines.push("## Resumo dos Filtros Aplicados");
    lines.push("");
    lines.push("| Motivo de Exclusão | Ocorrências |");
    lines.push("| --- | ---: |");
    for (const [reason, count] of reasons.sort((a, b) => b[1] - a[1])) {
      lines.push(`| \`${reason}\` | ${count} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
