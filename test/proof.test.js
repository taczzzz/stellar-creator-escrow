import assert from "node:assert/strict";
import test from "node:test";
import {
  computeProofSha256,
  normalizeProofUrl,
  normalizeSha256,
  verifyProofSha256,
} from "../src/proof.js";

test("normalizeProofUrl accepts valid https/http URLs and rejects invalid ones", () => {
  assert.equal(
    normalizeProofUrl("  https://cdn.example.com/reel.mp4 "),
    "https://cdn.example.com/reel.mp4",
  );
  assert.throws(() => normalizeProofUrl("ftp://example.com/file.mp4"), /http or https/i);
  assert.throws(() => normalizeProofUrl("not-a-url"), /valid URL/i);
  assert.throws(() => normalizeProofUrl(""), /required/i);
});

test("computeProofSha256 produces deterministic 64-char hex digest and verifies cleanly", () => {
  const hash1 = computeProofSha256({
    taskId: "tsk_unit01",
    proofUrl: "https://cdn.example.com/deliverable.mp4",
    content: "v1-final",
  });
  const hash2 = computeProofSha256({
    taskId: "tsk_unit01",
    proofUrl: "https://cdn.example.com/deliverable.mp4",
    content: "v1-final",
  });
  const hashDifferent = computeProofSha256({
    taskId: "tsk_unit01",
    proofUrl: "https://cdn.example.com/deliverable.mp4",
    content: "v2-edited",
  });

  assert.equal(hash1.length, 64);
  assert.equal(hash1, hash2);
  assert.notEqual(hash1, hashDifferent);

  const ok = verifyProofSha256({
    taskId: "tsk_unit01",
    proofUrl: "https://cdn.example.com/deliverable.mp4",
    content: "v1-final",
    expectedHash: hash1.toUpperCase(),
  });
  assert.equal(ok.valid, true);

  const mismatch = verifyProofSha256({
    taskId: "tsk_unit01",
    proofUrl: "https://cdn.example.com/deliverable.mp4",
    content: "tampered",
    expectedHash: hash1,
  });
  assert.equal(mismatch.valid, false);
});

test("normalizeSha256 rejects malformed hashes", () => {
  assert.throws(() => normalizeSha256("short"), /64-character hex/i);
  assert.throws(() => normalizeSha256("z".repeat(64)), /64-character hex/i);
});
