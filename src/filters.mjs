import { DEFAULT_CONFIG } from "./config.mjs";

const ALLOWED_CURRENCIES = new Set(["USDC", "USDT", "DAI", "USD"]);
const PURE_SOFTWARE_CATEGORIES = new Set([
  "code",
  "coding",
  "games",
  "bugfix",
  "api",
  "trading",
]);

const SOCIAL_OR_PROMPT_PATTERN =
  /\b(boost.*on x|post.*on x|send x to|twitter|discord|reddit|telegram|funny line|one-liner|laugh-off|funniest|recipe contest|placard|horoscope|one-star review|pitch .* in one line)\b/i;

const HARDWARE_PATTERN =
  /\b(rtx\s*\d+|gtx\s*\d+|rx\s*\d{4}|radeon|intel arc|igpu|physical gpu|ford f-150|tesla|car hardware|recipe for\s+(intel|rx|rtx|gtx|ryzen|amd|nvidia))\b/i;

const KYC_FIAT_PATTERN =
  /\b(kyc required|stripe connect only|w-9 required|w-8ben|passport required|ssn required)\b/i;

const EXPLICIT_CRYPTO_PAYOUT_PATTERN =
  /\b(crypto\s+wallet(?:\s+payout)?|wallet\s+payout|usdc\s+payout|paid\s+in\s+usdc|no[- ]kyc)\b/i;

const NON_STABLE_TITLE_REWARD_PATTERN =
  /\b\d+(?:\.\d+)?\s*(?:rtc|xp|points?|pts|credits?)\b/i;

const MIRROR_REPO_PATTERN =
  /(?:bounty-plaza|automated ci conformance mirror|not reviewed on this mirror|原始链接\s*\/\s*source url)/i;

/**
 * Evaluates whether an opportunity matches $0-upfront, no-KYC, non-social,
 * software-feasible criteria and computes a deterministic priority score.
 *
 * @param {Record<string, any>} opportunity Normalized opportunity object.
 * @param {Record<string, any>} [options] Filtering overrides and optional nowMs.
 * @returns {{ eligible: boolean, rejectReasons: string[], score: number, tier: string, hoursLeft: number | null }}
 */
export function evaluateOpportunity(opportunity, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const maxEntryFeeUsd = options.maxEntryFeeUsd ?? DEFAULT_CONFIG.maxEntryFeeUsd;
  const minHoursLeft = options.minHoursLeft ?? DEFAULT_CONFIG.minHoursLeft;
  const maxGithubComments =
    options.maxGithubComments ?? DEFAULT_CONFIG.maxGithubComments;
  const maxStaleDays = options.maxStaleDays ?? DEFAULT_CONFIG.maxStaleDays;
  const requestedChain = (options.chain || "all").toLowerCase();

  const rejectReasons = [];
  const title = String(opportunity.title || "");
  const slug = String(opportunity.slug || "");
  const description = String(opportunity.description || "");
  const skillsText = Array.isArray(opportunity.skills)
    ? opportunity.skills.join(" ")
    : "";
  const textCorpus = `${title} ${slug} ${description}`;
  const hardwareCorpus = `${textCorpus} ${skillsText}`;

  if (requestedChain !== "all" && opportunity.chain !== requestedChain) {
    rejectReasons.push("chain_mismatch");
  }

  if (Number(opportunity.entryFeeUsd || 0) > maxEntryFeeUsd) {
    rejectReasons.push("entry_fee_required");
  }

  const isMakeFunGrowth =
    opportunity.source === "make.fun" &&
    String(opportunity.category || "").toLowerCase() === "growth";
  if (
    opportunity.hasPrerequisites === true ||
    isMakeFunGrowth ||
    SOCIAL_OR_PROMPT_PATTERN.test(textCorpus)
  ) {
    rejectReasons.push("social_or_prereq_required");
  }

  let hoursLeft = null;
  if (opportunity.deadline) {
    const deadlineMs = Date.parse(String(opportunity.deadline));
    if (Number.isFinite(deadlineMs)) {
      const rawHoursLeft = (deadlineMs - nowMs) / 3_600_000;
      hoursLeft = Math.round(rawHoursLeft * 100) / 100;
      if (rawHoursLeft < minHoursLeft) {
        rejectReasons.push("expired_or_too_soon");
      }
    }
  }

  if (HARDWARE_PATTERN.test(hardwareCorpus)) {
    rejectReasons.push("hardware_required");
  }

  if (
    KYC_FIAT_PATTERN.test(textCorpus) &&
    !EXPLICIT_CRYPTO_PAYOUT_PATTERN.test(textCorpus)
  ) {
    rejectReasons.push("kyc_or_fiat_only");
  }

  const competition = Math.max(Number(opportunity.competitionCount || 0), 0);
  if (opportunity.source === "github" && competition > maxGithubComments) {
    rejectReasons.push("saturated_github_issue");
  }

  if (opportunity.source === "github" && opportunity.updatedAt) {
    const updatedMs = Date.parse(String(opportunity.updatedAt));
    if (
      Number.isFinite(updatedMs) &&
      nowMs - updatedMs > maxStaleDays * 86_400_000
    ) {
      rejectReasons.push("stale_github_issue");
    }
  }

  const currency = String(opportunity.currency || "").toUpperCase();
  const nonStableTitleOnly =
    NON_STABLE_TITLE_REWARD_PATTERN.test(title) && !/\busdc\b/i.test(title);
  if (!ALLOWED_CURRENCIES.has(currency) || nonStableTitleOnly) {
    rejectReasons.push("non_stablecoin");
  }

  const mirrorCorpus = `${opportunity.url || ""} ${title} ${description}`;
  if (MIRROR_REPO_PATTERN.test(mirrorCorpus)) {
    rejectReasons.push("mirror_or_aggregator_repo");
  }

  if (rejectReasons.length > 0) {
    return {
      eligible: false,
      rejectReasons,
      score: 0,
      tier: "EXCLUDED",
      hoursLeft,
    };
  }

  const effectiveReward = Math.max(Number(opportunity.rewardUsd || 0), 1);
  const effectivePlaces = Math.min(
    Math.max(Number(opportunity.paidPlaces || 1), 1),
    50
  );
  let score =
    (effectiveReward * Math.sqrt(effectivePlaces)) / Math.log2(competition + 4);

  if (opportunity.escrowVerified === true) {
    score *= 1.3;
  }
  if (PURE_SOFTWARE_CATEGORIES.has(String(opportunity.category || "").toLowerCase())) {
    score *= 1.25;
  }
  if (effectivePlaces >= 10) {
    score *= 1.2;
  }
  if (competition <= 20) {
    score *= 1.25;
  }
  if (hoursLeft !== null && hoursLeft < 12) {
    score *= 0.8;
  }

  const roundedScore = Math.round(score * 100) / 100;
  let tier = "C";
  if (roundedScore >= 250) {
    tier = "S";
  } else if (roundedScore >= 90) {
    tier = "A";
  } else if (roundedScore >= 25) {
    tier = "B";
  }

  return {
    eligible: true,
    rejectReasons,
    score: roundedScore,
    tier,
    hoursLeft,
  };
}
