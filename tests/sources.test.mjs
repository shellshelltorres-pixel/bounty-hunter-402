import test from "node:test";
import assert from "node:assert/strict";
import { fetchMakeFun } from "../src/sources/makefun.mjs";
import { fetchOwockibot, parseUsdcReward } from "../src/sources/owockibot.mjs";
import { fetchTaskBounty } from "../src/sources/taskbounty.mjs";
import {
  extractUsdReward,
  fetchGithubUsdcBounties,
} from "../src/sources/github.mjs";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("fetchMakeFun paginates cursors and deduplicates normalized items", async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    if (!url.includes("cursor=")) {
      return jsonResponse({
        items: [
          {
            slug: "tiny-spreadsheet",
            title: "Tiny Spreadsheet",
            rewardAmount: 150,
            paidPlaces: 50,
            entryFeeUsd: null,
            submissionCount: 0,
            category: "Code",
            skills: ["Python"],
            prerequisites: null,
            escrowLifecycle: { state: "open" },
            deadline: "2026-12-03T22:00:00.000Z",
          },
        ],
        next_cursor: "page2token",
      });
    }
    return jsonResponse({
      items: [
        {
          slug: "tiny-spreadsheet",
          title: "Tiny Spreadsheet Duplicate",
          rewardAmount: 150,
        },
        {
          slug: "nonogram-solver",
          title: "Nonogram Solver",
          rewardAmount: 150,
          paidPlaces: 50,
          entryFeeUsd: "0",
          submissionCount: 2,
          category: "Code",
        },
      ],
      next_cursor: null,
    });
  };

  const res = await fetchMakeFun({ maxMakeFunPages: 5 }, mockFetch);
  assert.equal(res.ok, true);
  assert.equal(res.meta.pagesFetched, 2);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes("cursor=page2token"));
  assert.equal(res.count, 2);
  assert.equal(res.opportunities[0].chain, "solana");
  assert.equal(res.opportunities[0].escrowVerified, true);
  assert.match(res.opportunities[0].gasNote, /sol_top_up/);
});

test("fetchOwockibot converts 6-decimal USDC base units and filters open status only", async () => {
  assert.equal(parseUsdcReward("104860000"), 104.86);
  assert.equal(parseUsdcReward("50"), 50);
  assert.equal(parseUsdcReward("25.5"), 25.5);

  const mockFetch = async () =>
    jsonResponse([
      {
        id: "1",
        uuid: "open-uuid-1",
        title: "Open Base SDK Fix",
        reward: "50000000",
        status: "open",
        deadline: 1796256000000,
        payment: { chain: "base", token: "USDC" },
      },
      {
        id: "2",
        uuid: "done-uuid-2",
        title: "Completed Task",
        reward: "104860000",
        status: "completed",
      },
    ]);

  const res = await fetchOwockibot({}, mockFetch);
  assert.equal(res.ok, true);
  assert.equal(res.meta.totalHistorical, 2);
  assert.equal(res.count, 1);
  assert.equal(res.opportunities[0].rewardUsd, 50);
  assert.equal(res.opportunities[0].chain, "base");
  assert.equal(res.opportunities[0].escrowVerified, true);
});

test("fetchTaskBounty handles empty and populated feeds cleanly", async () => {
  const emptyRes = await fetchTaskBounty({}, async () =>
    jsonResponse({ data: [], meta: { availability: "empty", count: 0 } })
  );
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.count, 0);

  const populatedRes = await fetchTaskBounty({}, async () =>
    jsonResponse({
      data: [
        {
          id: "tb-99",
          title: "Fix Base x402 verifier edge case",
          reward_usd: 75,
          url: "https://www.task-bounty.com/tasks/tb-99",
          submissions_count: 1,
        },
      ],
      meta: { count: 1 },
    })
  );
  assert.equal(populatedRes.count, 1);
  assert.equal(populatedRes.opportunities[0].source, "task-bounty");
  assert.equal(populatedRes.opportunities[0].chain, "base");
  assert.equal(populatedRes.opportunities[0].rewardUsd, 75);
});

test("fetchGithubUsdcBounties deduplicates, parses USD, skips PRs, and ignores env GITHUB_TOKEN", async () => {
  assert.equal(extractUsdReward("[BOUNTY $50] Fix changelog"), 50);
  assert.equal(extractUsdReward("Reward: $10k bounty"), 10000);
  assert.equal(extractUsdReward("Pays 200 USDC on Base"), 200);

  const previousGithubToken = process.env.GITHUB_TOKEN;
  const previousBountyToken = process.env.BOUNTY_GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "ghp_invalid_injected_codespace_token";
  delete process.env.BOUNTY_GITHUB_TOKEN;

  const seenAuthHeaders = [];
  const mockFetch = async (_url, init) => {
    seenAuthHeaders.push(init?.headers?.Authorization || null);
    return jsonResponse({
      items: [
        {
          number: 1,
          repository_url: "https://api.github.com/repos/example/repo",
          html_url: "https://github.com/example/repo/issues/1",
          title: "[BOUNTY $120] Add Base USDC verifier",
          comments: 3,
          labels: [{ name: "bounty" }],
          body: "Paid in USDC on Base.",
          created_at: "2026-11-30T10:00:00Z",
          updated_at: "2026-12-01T10:00:00Z",
        },
        {
          number: 2,
          repository_url: "https://api.github.com/repos/example/repo",
          html_url: "https://github.com/example/repo/pull/2",
          pull_request: { url: "https://api.github.com/repos/example/repo/pulls/2" },
          title: "Open PR should be skipped",
          comments: 0,
        },
      ],
    });
  };

  try {
    const res = await fetchGithubUsdcBounties({}, mockFetch);
    assert.equal(seenAuthHeaders.length, 2);
    assert.deepEqual(seenAuthHeaders, [null, null]);
    assert.equal(res.count, 1);
    assert.equal(res.opportunities[0].rewardUsd, 120);
    assert.equal(res.opportunities[0].chain, "base");
  } finally {
    if (previousGithubToken !== undefined) {
      process.env.GITHUB_TOKEN = previousGithubToken;
    } else {
      delete process.env.GITHUB_TOKEN;
    }
    if (previousBountyToken !== undefined) {
      process.env.BOUNTY_GITHUB_TOKEN = previousBountyToken;
    }
  }
});
