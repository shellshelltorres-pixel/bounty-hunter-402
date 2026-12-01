/**
 * Central runtime configuration for bounty-hunter-402.
 * Never store private keys, seed phrases, or secret tokens in this file.
 */
export const DEFAULT_CONFIG = Object.freeze({
  baseColdWallet:
    process.env.BASE_COLD_WALLET || "0x1aF95E56627F67E8AeD0eDa2a593d2d503833809",
  solanaColdWallet: process.env.SOLANA_COLD_WALLET || "",
  requestTimeoutMs: 15_000,
  userAgent: "bounty-hunter-402/1.0",
  maxEntryFeeUsd: 0,
  minHoursLeft: 2,
  maxGithubComments: 25,
  maxStaleDays: 45,
  maxMakeFunPages: 6,
});
