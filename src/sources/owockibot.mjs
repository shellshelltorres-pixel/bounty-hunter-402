import { fetchJson } from "./http.mjs";

const OWOCKIBOT_URL = "https://bounty.owockibot.xyz/bounties";

/**
 * Parses Owockibot reward values, converting 6-decimal USDC base units
 * (integer >= 10000) into human-readable USD amounts.
 *
 * @param {string | number | null | undefined} raw Raw reward field.
 * @returns {number} Reward in USDC.
 */
export function parseUsdcReward(raw) {
  if (raw === null || raw === undefined || raw === "") {
    return 0;
  }
  const str = String(raw).trim();
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return 0;
  }
  if (Number.isInteger(num) && !str.includes(".") && num >= 10_000) {
    return num / 1_000_000;
  }
  return num;
}

function normalizeTimestamp(value) {
  if (!value) {
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function normalizeOwockibotItem(item) {
  const id = String(item.id ?? item.uuid ?? "");
  return {
    id: `owockibot:${id}`,
    source: "owockibot",
    chain: String(item.payment?.chain || item.chain || "base").toLowerCase(),
    currency: String(item.payment?.token || item.currency || "USDC").toUpperCase(),
    title: String(item.title || `Owockibot Bounty #${id}`),
    slug: String(item.uuid || id),
    url: String(
      item.url || `https://bounty.owockibot.xyz/bounties/${item.uuid || id}`
    ),
    requirementsUrl: null,
    rewardUsd: parseUsdcReward(item.reward ?? item.payment?.grossReward ?? 0),
    paidPlaces: 1,
    entryFeeUsd: 0,
    competitionCount: Number(item.submissionsCount ?? item.claimsCount ?? 0),
    category: "Code",
    skills: Array.isArray(item.tags) ? item.tags : [],
    harnessKind: null,
    hasPrerequisites: false,
    escrowVerified: true,
    deadline: normalizeTimestamp(item.deadline),
    publishedAt: normalizeTimestamp(item.createdAt),
    updatedAt: normalizeTimestamp(item.updatedAt || item.createdAt),
    gasNote: null,
    description: String(item.description || ""),
  };
}

/**
 * Fetches open Base USDC bounties from bounty.owockibot.xyz.
 *
 * @param {Record<string, any>} [options] Source options.
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<{ source: string, chain: string, ok: boolean, count: number, opportunities: any[], meta: { totalHistorical: number, openCount: number } }>}
 */
export async function fetchOwockibot(options = {}, fetchImpl = fetch) {
  const list = await fetchJson(OWOCKIBOT_URL, options, fetchImpl);
  const items = Array.isArray(list) ? list : [];
  const opportunities = items
    .filter((item) => item?.status === "open")
    .map(normalizeOwockibotItem);

  return {
    source: "owockibot",
    chain: "base",
    ok: true,
    count: opportunities.length,
    opportunities,
    meta: {
      totalHistorical: items.length,
      openCount: opportunities.length,
    },
  };
}
