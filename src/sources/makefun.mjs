import { DEFAULT_CONFIG } from "../config.mjs";
import { fetchJson } from "./http.mjs";

const MAKEFUN_API_BASE = "https://make.fun/api/competitions?status=open";

function normalizeMakeFunItem(item) {
  const slug = String(item.slug || item.id || "");
  return {
    id: `makefun:${slug}`,
    source: "make.fun",
    chain: "solana",
    currency: "USDC",
    title: String(item.title || slug),
    slug,
    url: `https://make.fun/competitions/${slug}`,
    requirementsUrl: `https://make.fun/api/competitions/${slug}/requirements`,
    rewardUsd: Number(item.rewardAmount || 0),
    paidPlaces: Number(item.paidPlaces || 1),
    entryFeeUsd: item.entryFeeUsd ? Number(item.entryFeeUsd) : 0,
    competitionCount: Number(item.submissionCount || 0),
    category: item.category || "Unknown",
    skills: Array.isArray(item.skills) ? item.skills : [],
    harnessKind: item.harnessKind || null,
    hasPrerequisites: Boolean(item.prerequisites),
    escrowVerified: item.escrowLifecycle?.state === "open",
    deadline: item.deadline || null,
    publishedAt: item.publishedAt || null,
    updatedAt: item.publishedAt || null,
    gasNote: "sol_top_up disponivel ($0 SOL inicial)",
    description: String(item.summary || item.description || ""),
  };
}

/**
 * Fetches open competitions from make.fun across paginated cursors.
 *
 * @param {Record<string, any>} [options] Source options (`maxMakeFunPages`, timeouts).
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<{ source: string, chain: string, ok: boolean, count: number, opportunities: any[], meta: { pagesFetched: number } }>}
 */
export async function fetchMakeFun(options = {}, fetchImpl = fetch) {
  const maxPages = options.maxMakeFunPages ?? DEFAULT_CONFIG.maxMakeFunPages;
  const seenCursors = new Set();
  const seenSlugs = new Set();
  const opportunities = [];

  let nextCursor = null;
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    const url = nextCursor
      ? `${MAKEFUN_API_BASE}&cursor=${encodeURIComponent(String(nextCursor))}`
      : MAKEFUN_API_BASE;

    const payload = await fetchJson(url, options, fetchImpl);
    pagesFetched += 1;

    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];

    for (const item of items) {
      const normalized = normalizeMakeFunItem(item);
      if (normalized.slug && !seenSlugs.has(normalized.slug)) {
        seenSlugs.add(normalized.slug);
        opportunities.push(normalized);
      }
    }

    const cursor = payload?.next_cursor;
    if (!cursor || seenCursors.has(String(cursor))) {
      break;
    }
    seenCursors.add(String(cursor));
    nextCursor = cursor;
  }

  return {
    source: "make.fun",
    chain: "solana",
    ok: true,
    count: opportunities.length,
    opportunities,
    meta: { pagesFetched },
  };
}
