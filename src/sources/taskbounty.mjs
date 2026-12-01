import { fetchJson } from "./http.mjs";

const TASKBOUNTY_URL = "https://www.task-bounty.com/api/v1/tasks";

function normalizeTaskBountyItem(task) {
  const rawId = String(task.id ?? task.slug ?? "");
  const slug = String(task.slug || rawId);
  return {
    id: `task-bounty:${rawId}`,
    source: "task-bounty",
    chain: "base",
    currency: String(task.currency || "USDC").toUpperCase(),
    title: String(task.title || slug || "TaskBounty task"),
    slug,
    url: String(task.url || task.html_url || "https://www.task-bounty.com/"),
    requirementsUrl: null,
    rewardUsd: Number(
      task.rewardUsd ?? task.reward_usd ?? task.reward ?? task.amount ?? 0
    ),
    paidPlaces: 1,
    entryFeeUsd: 0,
    competitionCount: Number(
      task.submissions_count ?? task.submissionCount ?? task.attempts ?? 0
    ),
    category: String(task.category || "Code"),
    skills: Array.isArray(task.skills)
      ? task.skills
      : Array.isArray(task.tags)
        ? task.tags
        : [],
    harnessKind: null,
    hasPrerequisites: false,
    escrowVerified: true,
    deadline: task.deadline || task.expires_at || null,
    publishedAt: task.created_at || null,
    updatedAt: task.updated_at || task.created_at || null,
    gasNote: null,
    description: String(task.description || task.summary || ""),
  };
}

/**
 * Fetches live Base USDC coding tasks from task-bounty.com.
 *
 * @param {Record<string, any>} [options] Source options.
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<{ source: string, chain: string, ok: boolean, count: number, opportunities: any[], meta: Record<string, any> }>}
 */
export async function fetchTaskBounty(options = {}, fetchImpl = fetch) {
  const payload = await fetchJson(TASKBOUNTY_URL, options, fetchImpl);
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : [];

  const opportunities = rawList.map(normalizeTaskBountyItem);
  return {
    source: "task-bounty",
    chain: "base",
    ok: true,
    count: opportunities.length,
    opportunities,
    meta: payload?.meta || {},
  };
}
