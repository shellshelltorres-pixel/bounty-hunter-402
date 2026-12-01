import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/**
 * Encodes a byte buffer into a Bitcoin/Solana Base58 string.
 *
 * @param {Uint8Array | Buffer} bytes Input bytes.
 * @returns {string} Base58-encoded string.
 */
export function encodeBase58(bytes) {
  if (!bytes || bytes.length === 0) {
    return "";
  }

  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1;
  }

  const digits = [0];
  for (let i = leadingZeros; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }

  let encoded = "1".repeat(leadingZeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    encoded += BASE58_ALPHABET[digits[i]];
  }
  return encoded;
}

function assertOutsideGitRepo(resolvedTargetPath) {
  const parts = resolvedTargetPath.split(path.sep);
  if (parts.includes(".git")) {
    throw new Error("Refusing to write keypair inside a .git directory.");
  }

  let current = path.dirname(resolvedTargetPath);
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) {
      throw new Error(
        `Refusing to write operational keypair inside git repository: ${current}`
      );
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
}

/**
 * Creates a fresh $0 operational Ed25519 Solana keypair JSON file outside any git repo
 * using strict 0o600 permissions and returns only the public Base58 address and path.
 *
 * @param {string} outputPath Destination keypair JSON path.
 * @returns {{ publicKeyBase58: string, keypairPath: string }}
 */
export function initOperationalSolanaKeypair(outputPath) {
  const resolvedPath = path.resolve(outputPath);
  assertOutsideGitRepo(resolvedPath);

  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" });
  const privBytes = Buffer.from(jwk.d, "base64url");
  const pubBytes = Buffer.from(jwk.x, "base64url");
  const secretKeyArray = Array.from(Buffer.concat([privBytes, pubBytes]));

  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(resolvedPath, JSON.stringify(secretKeyArray), {
    mode: 0o600,
    flag: "wx",
  });

  return {
    publicKeyBase58: encodeBase58(pubBytes),
    keypairPath: resolvedPath,
  };
}
