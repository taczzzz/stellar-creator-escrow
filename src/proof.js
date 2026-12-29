import { createHash } from "node:crypto";

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

/**
 * Validates that a proof URL uses http(s) and returns its normalized href.
 */
export function normalizeProofUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error("Proof URL is required");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Proof URL must be a valid URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Proof URL must use http or https");
  }
  return parsed.href;
}

/**
 * Computes a deterministic SHA-256 hex digest from proof URL + deliverable content/metadata.
 */
export function computeProofSha256({ taskId, proofUrl, content = "" }) {
  if (typeof taskId !== "string" || !taskId.trim()) {
    throw new Error("taskId is required to compute proof hash");
  }
  const normalizedUrl = normalizeProofUrl(proofUrl);
  const canonicalPayload = JSON.stringify({
    taskId: taskId.trim(),
    proofUrl: normalizedUrl,
    content: String(content),
  });
  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

/**
 * Validates a 64-character lowercase hex SHA-256 digest.
 */
export function normalizeSha256(hash) {
  if (typeof hash !== "string") {
    throw new Error("Proof SHA-256 hash must be a string");
  }
  const normalized = hash.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(normalized)) {
    throw new Error("Proof SHA-256 hash must be a 64-character hex string");
  }
  return normalized;
}

/**
 * Verifies that a supplied proof payload matches the expected SHA-256 digest.
 */
export function verifyProofSha256({ taskId, proofUrl, content = "", expectedHash }) {
  const computed = computeProofSha256({ taskId, proofUrl, content });
  const expected = normalizeSha256(expectedHash);
  return {
    valid: computed === expected,
    computedHash: computed,
    expectedHash: expected,
  };
}
