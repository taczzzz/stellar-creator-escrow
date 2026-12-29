import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { EscrowStore } from "../src/escrow-store.js";
import { createAppServer } from "../src/server.js";

function createMockStellarClient() {
  let seq = 1;
  return {
    generateKeypair() {
      const id = seq++;
      return { publicKey: () => `MOCK_STELLAR_ACCOUNT_${id}` };
    },
    async fundWithFriendbot(publicKey) {
      return { publicKey, txHash: `MOCK_FRIENDBOT_TX_${seq++}`, ledger: 100 };
    },
    async getNativeBalance() {
      return "10000.0000000";
    },
    async createEscrowClaimableBalance({ amountXlm, deadlineUnix }) {
      const n = seq++;
      return {
        txHash: `MOCK_LOCK_TX_${n}`,
        ledger: 101,
        claimableBalanceId: `MOCK_CB_${n}`,
        amountXlm: Number(amountXlm).toFixed(7),
        deadlineUnix,
      };
    },
    async anchorProofOnChain({ taskId, proofSha256 }) {
      return {
        txHash: `MOCK_PROOF_TX_${seq++}`,
        ledger: 102,
        dataKey: `proof:${taskId}`,
        proofSha256,
      };
    },
    async releaseRewardToCreator({ amountXlm }) {
      return {
        txHash: `MOCK_RELEASE_TX_${seq++}`,
        ledger: 103,
        amountXlm,
      };
    },
    async refundRewardToBrand({ amountXlm }) {
      return {
        txHash: `MOCK_REFUND_TX_${seq++}`,
        ledger: 104,
        amountXlm,
      };
    },
  };
}

test("HTTP server serves static UI and completes Approve->Release and Reject->Refund flows", async () => {
  const store = new EscrowStore();
  const stellarClient = createMockStellarClient();
  const server = createAppServer({
    store,
    stellarClient,
    publicDir: resolve("public"),
  });

  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Static UI index.html served cleanly
    const uiRes = await fetch(`${baseUrl}/`);
    assert.equal(uiRes.status, 200);
    const html = await uiRes.text();
    assert.match(html, /Creator Task Escrow/);

    // 2. Bootstrap wallets
    const bootRes = await fetch(`${baseUrl}/api/wallets/bootstrap`, { method: "POST" });
    assert.equal(bootRes.status, 201);
    const bootData = await bootRes.json();
    assert.equal(bootData.initialized, true);
    assert.ok(bootData.wallets.brand.publicKey);

    // 3. Flow A: Lock -> Proof -> Approve & Release
    const createARes = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Video Deliverable", rewardXlm: 25 }),
    });
    assert.equal(createARes.status, 201);
    const { task: taskA } = await createARes.json();
    assert.equal(taskA.status, "LOCKED");

    const proofARes = await fetch(`${baseUrl}/api/tasks/${taskA.id}/proof`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        proofUrl: "https://cdn.example.com/video-v1.mp4",
        proofNotes: "Final cut",
      }),
    });
    assert.equal(proofARes.status, 200);
    const { task: taskAProof } = await proofARes.json();
    assert.equal(taskAProof.status, "PROOF_SUBMITTED");
    assert.equal(taskAProof.proof.sha256.length, 64);

    const approveRes = await fetch(`${baseUrl}/api/tasks/${taskA.id}/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reviewerNotes: "Approved" }),
    });
    assert.equal(approveRes.status, 200);
    const { task: taskAReleased } = await approveRes.json();
    assert.equal(taskAReleased.status, "RELEASED");
    assert.ok(taskAReleased.transactions.settlementTxHash);

    // 4. Flow B: Lock -> Proof -> Reject & Refund
    const createBRes = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Banner Asset", rewardXlm: 15 }),
    });
    assert.equal(createBRes.status, 201);
    const { task: taskB } = await createBRes.json();

    await fetch(`${baseUrl}/api/tasks/${taskB.id}/proof`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        proofUrl: "https://cdn.example.com/banner-draft.png",
        proofNotes: "Incomplete draft",
      }),
    });

    const rejectRes = await fetch(`${baseUrl}/api/tasks/${taskB.id}/reject`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Did not meet brief" }),
    });
    assert.equal(rejectRes.status, 200);
    const { task: taskBRefunded } = await rejectRes.json();
    assert.equal(taskBRefunded.status, "REFUNDED");
    assert.ok(taskBRefunded.transactions.settlementTxHash);
  } finally {
    await new Promise((done) => server.close(done));
  }
});
