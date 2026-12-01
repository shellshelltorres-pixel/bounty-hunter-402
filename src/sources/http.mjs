import { DEFAULT_CONFIG } from "../config.mjs";

/**
 * Fetches JSON from a public API endpoint with timeout handling and status checks.
 *
 * @param {string} url Target URL.
 * @param {Record<string, any>} [options] Request options and headers.
 * @param {typeof fetch} [fetchImpl] Optional fetch implementation for testing.
 * @returns {Promise<any>} Parsed JSON response body.
 */
export async function fetchJson(url, options = {}, fetchImpl = fetch) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_CONFIG.requestTimeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        "User-Agent": options.userAgent || DEFAULT_CONFIG.userAgent,
        Accept: "application/json",
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
