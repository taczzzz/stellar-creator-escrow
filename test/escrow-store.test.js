import assert from "node:assert/strict";
import test from "node:test";
import { EscrowStore, formatXlmAmount, TASK_STATUS } from "../src/escrow-store.js";
import { computeProofSha256 } from "../src/proof.js";

test("formatXlmAmount formats positive numbers to 7 decimals and rejects non-positive", () => {
  assert.equal(formatXlmAmount(25), "25.0000000");
  assert.equal(formatXlmAmount("12.5"), "12.5000000");
  assert.throws(() => formatXlmAmount(0), /positive/i);
  assert.throws(() => formatXlmAmount(-5), /positive/i);
});

test("EscrowStore supports Lock -> Proof -> Approve/Release lifecycle", async () => {
  const store = new EscrowStore();
  const task = await store.createLockedTask({
    id: "tsk_release01",
    title: "Launch Video",
    description: "30s vertical video",
    rewardXlm: 25,
    brandPublicKey: "MOCK_BRAND_PUBKEY",
    creatorPublicKey: "MOCK_CREATOR_PUBKEY",
    escrowPublicKey: "MOCK_ESCROW_PUBKEY",
    deadlineUnix: Math.floor(Date.now() / 1000) + 3600,
    claimableBalanceId: "MOCK_CB_ID_1",
    lockTxHash: "MOCK_LOCK_TX_1",
  });

  assert.equal(task.status, TASK_STATUS.LOCKED);
  assert.equal(task.rewardXlm, "25.0000000");

  // Cannot approve before proof is submitted
  await assert.rejects(
    () => store.recordApprovalRelease(task.id, { settlementTxHash: "MOCK_RELEASE_TX_1" }),
    /Cannot approve and release/i,
  );

  const proofUrl = "https://cdn.example.com/final.mp4";
  const proofSha256 = computeProofSha256({ taskId: task.id, proofUrl, content: "final" });

  const withProof = await store.recordProof(task.id, {
    proofUrl,
    proofSha256,
    proofNotes: "Final deliverable",
    proofTxHash: "MOCK_PROOF_TX_1",
  });
  assert.equal(withProof.status, TASK_STATUS.PROOF_SUBMITTED);
  assert.equal(withProof.proof.sha256, proofSha256);

  const released = await store.recordApprovalRelease(task.id, {
    settlementTxHash: "MOCK_RELEASE_TX_1",
    reviewerNotes: "Verified",
  });
  assert.equal(released.status, TASK_STATUS.RELEASED);
  assert.equal(released.decision.outcome, "APPROVED");
  assert.equal(released.transactions.settlementTxHash, "MOCK_RELEASE_TX_1");

  // Terminal state cannot be refunded afterward
  await assert.rejects(
    () => store.recordRejectionRefund(task.id, { settlementTxHash: "MOCK_REFUND_TX_X" }),
    /Cannot reject and refund/i,
  );
});

test("EscrowStore supports Lock -> Proof -> Reject/Refund lifecycle", async () => {
  const store = new EscrowStore();
  const task = await store.createLockedTask({
    id: "tsk_refund01",
    title: "Banner Design",
    rewardXlm: 15,
    brandPublicKey: "MOCK_BRAND_PUBKEY",
    creatorPublicKey: "MOCK_CREATOR_PUBKEY",
    escrowPublicKey: "MOCK_ESCROW_PUBKEY",
    deadlineUnix: Math.floor(Date.now() / 1000) + 3600,
    claimableBalanceId: "MOCK_CB_ID_2",
    lockTxHash: "MOCK_LOCK_TX_2",
  });

  const proofUrl = "https://cdn.example.com/incomplete.png";
  const proofSha256 = computeProofSha256({ taskId: task.id, proofUrl, content: "draft" });

  await store.recordProof(task.id, {
    proofUrl,
    proofSha256,
    proofTxHash: "MOCK_PROOF_TX_2",
  });

  const refunded = await store.recordRejectionRefund(task.id, {
    settlementTxHash: "MOCK_REFUND_TX_2",
    reason: "Missing required dimensions",
  });
  assert.equal(refunded.status, TASK_STATUS.REFUNDED);
  assert.equal(refunded.decision.outcome, "REJECTED");
  assert.equal(refunded.transactions.settlementTxHash, "MOCK_REFUND_TX_2");
});
