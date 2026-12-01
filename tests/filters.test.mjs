import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOpportunity } from "../src/filters.mjs";

const FIXED_NOW = Date.parse("2026-12-01T21:00:00.000Z");

function makeBaseOpportunity(overrides = {}) {
  return {
    id: "makefun:sample",
    source: "make.fun",
    chain: "solana",
    currency: "USDC",
    title: "Build a tiny spreadsheet",
    slug: "tiny-spreadsheet",
    rewardUsd: 150,
    paidPlaces: 50,
    entryFeeUsd: 0,
    competitionCount: 0,
    category: "Code",
    skills: ["Python", "Rust"],
    hasPrerequisites: false,
    escrowVerified: true,
    deadline: "2026-12-03T22:00:00.000Z",
    updatedAt: "2026-12-01T18:00:00.000Z",
    description: "Pure coding challenge.",
    ...overrides,
  };
}

test("rejects paid entry fees under $0 upfront policy unless overridden", () => {
  const paidEntry = makeBaseOpportunity({ entryFeeUsd: 0.4 });
  const rejected = evaluateOpportunity(paidEntry, { nowMs: FIXED_NOW });
  assert.equal(rejected.eligible, false);
  assert.ok(rejected.rejectReasons.includes("entry_fee_required"));
  assert.equal(rejected.tier, "EXCLUDED");
  assert.equal(rejected.score, 0);

  const allowed = evaluateOpportunity(paidEntry, {
    nowMs: FIXED_NOW,
    maxEntryFeeUsd: 1,
  });
  assert.equal(allowed.eligible, true);
});

test("rejects social, Growth, and prerequisite-gated bounties", () => {
  const growth = evaluateOpportunity(
    makeBaseOpportunity({ category: "Growth", title: "Pitch a line" }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(growth.eligible, false);
  assert.ok(growth.rejectReasons.includes("social_or_prereq_required"));

  const prereq = evaluateOpportunity(
    makeBaseOpportunity({ hasPrerequisites: true }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(prereq.eligible, false);
  assert.ok(prereq.rejectReasons.includes("social_or_prereq_required"));

  const socialText = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      category: "Code",
      title: "Boost our post on Twitter and Discord",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(socialText.eligible, false);
  assert.ok(socialText.rejectReasons.includes("social_or_prereq_required"));
});

test("rejects hardware-dependent and KYC/fiat-only bounties", () => {
  const gpuBounty = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      title: "Bounty $50: recipe for Intel Arc B580 12 GB",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(gpuBounty.eligible, false);
  assert.ok(gpuBounty.rejectReasons.includes("hardware_required"));

  const f150Bounty = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      title: "[$10k bounty] Ford F-150 2026 support",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(f150Bounty.eligible, false);
  assert.ok(f150Bounty.rejectReasons.includes("hardware_required"));

  const kycOnly = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      description: "Payout via Stripe Connect only, KYC required and W-9 required.",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(kycOnly.eligible, false);
  assert.ok(kycOnly.rejectReasons.includes("kyc_or_fiat_only"));

  const cryptoOpt = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      description: "KYC required for Stripe, or choose USDC payout to Base wallet.",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(cryptoOpt.eligible, true);
});

test("rejects saturated/stale GitHub issues, near-expired deadlines, and non-stablecoins", () => {
  const saturated = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      deadline: null,
      competitionCount: 40,
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(saturated.eligible, false);
  assert.ok(saturated.rejectReasons.includes("saturated_github_issue"));

  const stale = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      deadline: null,
      updatedAt: "2026-09-01T00:00:00.000Z",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(stale.eligible, false);
  assert.ok(stale.rejectReasons.includes("stale_github_issue"));

  const expiringSoon = evaluateOpportunity(
    makeBaseOpportunity({ deadline: "2026-12-01T22:00:00.000Z" }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(expiringSoon.eligible, false);
  assert.ok(expiringSoon.rejectReasons.includes("expired_or_too_soon"));

  const rtcPoints = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      deadline: null,
      title: "Register in Ecosystem Contributors — 3 RTC per registration",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(rtcPoints.eligible, false);
  assert.ok(rtcPoints.rejectReasons.includes("non_stablecoin"));
});

test("applies chain filtering and ranks low-competition multi-place Code tasks in Tier S", () => {
  const spreadsheet = makeBaseOpportunity();
  const checkers = makeBaseOpportunity({
    slug: "tiny-checkers",
    title: "The strongest checkers engine",
    rewardUsd: 250,
    paidPlaces: 10,
    competitionCount: 6289,
    category: "Games",
  });
  const baseIssue = makeBaseOpportunity({
    id: "github:repo#1",
    source: "github",
    chain: "base",
    title: "Fix Base x402 verifier",
    rewardUsd: 50,
    paidPlaces: 1,
    competitionCount: 2,
    escrowVerified: false,
    deadline: null,
  });

  const baseFilter = evaluateOpportunity(spreadsheet, {
    nowMs: FIXED_NOW,
    chain: "base",
  });
  assert.equal(baseFilter.eligible, false);
  assert.ok(baseFilter.rejectReasons.includes("chain_mismatch"));

  const spreadsheetEval = evaluateOpportunity(spreadsheet, { nowMs: FIXED_NOW });
  const checkersEval = evaluateOpportunity(checkers, { nowMs: FIXED_NOW });
  const baseIssueEval = evaluateOpportunity(baseIssue, { nowMs: FIXED_NOW });

  assert.equal(spreadsheetEval.tier, "S");
  assert.ok(spreadsheetEval.score > checkersEval.score);
  assert.ok(checkersEval.score > baseIssueEval.score);
});

test("rejects mirror or aggregator GitHub repositories", () => {
  const bountyPlazaMirror = evaluateOpportunity(
    makeBaseOpportunity({
      source: "github",
      chain: "base",
      deadline: null,
      url: "https://github.com/zhangjiayang6835-cyber/bounty-plaza/issues/4379",
      title: "[Bounty] fix(http2_hpack): Fix HTTP/2 frame payload ceiling",
      description:
        "Automated CI Conformance Mirror Notice: manual pull requests from human engineers are not reviewed on this mirror.",
    }),
    { nowMs: FIXED_NOW }
  );
  assert.equal(bountyPlazaMirror.eligible, false);
  assert.ok(bountyPlazaMirror.rejectReasons.includes("mirror_or_aggregator_repo"));
});
