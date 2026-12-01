import { fetchJson } from "./http.mjs";

const GITHUB_SEARCH_QUERIES = [
  "https://api.github.com/search/issues?q=is:issue+is:open+label:bounty+%22USDC%22+%22Base%22&sort=updated&order=desc&per_page=20",
  "https://api.github.com/search/issues?q=is:issue+is:open+label:bounty+%22USDC%22&sort=updated&order=desc&per_page=20",
];

/**
 * Extracts a USD/USDC bounty amount from issue titles, labels, or descriptions.
 *
 * @param {string} text Text to inspect.
 * @returns {number} Extracted dollar reward, or 0 if not detected.
 */
export function extractUsdReward(text) {
  const source = String(text || "");
  if (!source) {
    return 0;
  }

  const dollarMatch = source.match(/\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?/);
  if (dollarMatch) {
    const base = Number(dollarMatch[1].replace(/,/g, ""));
    const suffix = (dollarMatch[2] || "").toLowerCase();
    if (Number.isFinite(base)) {
      if (suffix === "k") return base * 1_000;
      if (suffix === "m") return base * 1_000_000;
      return base;
    }
  }

  const usdcMatch = source.match(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*USDC\b/i);
  if (usdcMatch) {
    const amount = Number(usdcMatch[1].replace(/,/g, ""));
    if (Number.isFinite(amount)) {
      return amount;
    }
  }

  return 0;
}

function detectGithubChain(text) {
  const hasSolana = /\b(solana|spl)\b/i.test(text);
  const hasEvmBase = /\b(base|evm|ethereum|eip155:8453)\b/i.test(text);
  return hasSolana && !hasEvmBase ? "solana" : "base";
}

function normalizeGithubIssue(issue) {
  const labelNames = Array.isArray(issue.labels)
    ? issue.labels.map((l) => String(l?.name || "")).filter(Boolean)
    : [];
  const headerText = `${issue.title || ""} ${labelNames.join(" ")}`;
  const fullText = `${headerText} ${issue.body || ""}`;

  const rewardUsd =
    extractUsdReward(headerText) || extractUsdReward(issue.body || "");

  return {
    id: `github:${issue.repository_url || ""}#${issue.number}`,
    source: "github",
    chain: detectGithubChain(fullText),
    currency: "USDC",
    title: String(issue.title || `Issue #${issue.number}`),
    slug: `${issue.number}`,
    url: String(issue.html_url || ""),
    requirementsUrl: null,
    rewardUsd,
    paidPlaces: 1,
    entryFeeUsd: 0,
    competitionCount: Number(issue.comments || 0),
    category: "Code",
    skills: labelNames,
    harnessKind: null,
    hasPrerequisites: false,
    escrowVerified: false,
    deadline: null,
    publishedAt: issue.created_at || null,
    updatedAt: issue.updated_at || issue.created_at || null,
    gasNote: null,
    description: String(issue.body || "").slice(0, 2000),
  };
}

/**
 * Searches public GitHub open USDC bounty issues without reading GITHUB_TOKEN
 * from Codespace defaults unless BOUNTY_GITHUB_TOKEN or options.githubToken is supplied.
 *
 * @param {Record<string, any>} [options] Source options.
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<{ source: string, chain: string, ok: boolean, count: number, opportunities: any[], meta: { queriesRun: number } }>}
 */
export async function fetchGithubUsdcBounties(options = {}, fetchImpl = fetch) {
  const explicitToken =
    options.githubToken || process.env.BOUNTY_GITHUB_TOKEN || "";
  const headers = {
    Accept: "application/vnd.github+json",
  };
  if (explicitToken) {
    headers.Authorization = `Bearer ${explicitToken}`;
  }

  const seenUrls = new Set();
  const opportunities = [];

  for (const queryUrl of GITHUB_SEARCH_QUERIES) {
    const payload = await fetchJson(
      queryUrl,
      { ...options, headers },
      fetchImpl
    );
    const items = Array.isArray(payload?.items) ? payload.items : [];

    for (const issue of items) {
      if (issue?.pull_request || !issue?.html_url) {
        continue;
      }
      if (seenUrls.has(issue.html_url)) {
        continue;
      }
      seenUrls.add(issue.html_url);
      opportunities.push(normalizeGithubIssue(issue));
    }
  }

  return {
    source: "github",
    chain: "multi",
    ok: true,
    count: opportunities.length,
    opportunities,
    meta: { queriesRun: GITHUB_SEARCH_QUERIES.length },
  };
}
