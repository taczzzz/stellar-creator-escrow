import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { accountExplorerUrl, CONFIG, txExplorerUrl } from "./config.js";
import { EscrowStore, generateTaskId } from "./escrow-store.js";
import { computeProofSha256 } from "./proof.js";
import { StellarEscrowClient } from "./stellar-client.js";

async function runDemo() {
  const client = new StellarEscrowClient();
  const store = new EscrowStore();

  console.log("=== Stellar Creator Task Escrow — Live Testnet Demo ===");
  console.log(`Horizon: ${CONFIG.horizonUrl}`);
  console.log("");

  // 1. Create and fund Brand, Creator, and Escrow accounts via Friendbot
  const brand = client.generateKeypair();
  const creator = client.generateKeypair();
  const escrow = client.generateKeypair();

  console.log("[1/5] Funding Brand, Creator, and Escrow accounts via Friendbot...");
  const [brandFund, creatorFund, escrowFund] = await Promise.all([
    client.fundWithFriendbot(brand.publicKey()),
    client.fundWithFriendbot(creator.publicKey()),
    client.fundWithFriendbot(escrow.publicKey()),
  ]);

  console.log(`  Brand   : ${brand.publicKey()}`);
  console.log(`            Friendbot TX: ${brandFund.txHash}`);
  console.log(`  Creator : ${creator.publicKey()}`);
  console.log(`            Friendbot TX: ${creatorFund.txHash}`);
  console.log(`  Escrow  : ${escrow.publicKey()}`);
  console.log(`            Friendbot TX: ${escrowFund.txHash}`);
  console.log("");

  const deadlineUnix = Math.floor(Date.now() / 1000) + CONFIG.defaultDeadlineSeconds;

  // 2. FLOW A: Lock Reward -> Submit Proof -> Approve & Release
  console.log("[2/5] Flow A (Approve -> Release): Brand locks 25 XLM in Claimable Balance...");
  const taskAId = generateTaskId();
  const lockA = await client.createEscrowClaimableBalance({
    brandKeypair: brand,
    escrowPublicKey: escrow.publicKey(),
    amountXlm: 25,
    deadlineUnix,
    taskId: taskAId,
  });

  await store.createLockedTask({
    id: taskAId,
    title: "30s Product Launch Reel",
    description: "Deliver 1080p MP4 vertical reel with brand callout and raw project link.",
    rewardXlm: 25,
    brandPublicKey: brand.publicKey(),
    creatorPublicKey: creator.publicKey(),
    escrowPublicKey: escrow.publicKey(),
    deadlineUnix,
    claimableBalanceId: lockA.claimableBalanceId,
    lockTxHash: lockA.txHash,
  });

  console.log(`  Task A ID            : ${taskAId}`);
  console.log(`  Claimable Balance ID : ${lockA.claimableBalanceId}`);
  console.log(`  Lock TX Hash         : ${lockA.txHash}`);
  console.log(`  Explorer             : ${txExplorerUrl(lockA.txHash)}`);
  console.log("");

  console.log("[3/5] Flow A: Creator submits Proof URL + SHA-256 on-chain...");
  const proofAUrl = "https://cdn.example.com/deliverables/launch-reel-final-v1.mp4";
  const proofAContent = "deliverable=launch-reel-final-v1.mp4;duration=30s;codec=h264";
  const proofASha256 = computeProofSha256({
    taskId: taskAId,
    proofUrl: proofAUrl,
    content: proofAContent,
  });

  const proofATx = await client.anchorProofOnChain({
    creatorKeypair: creator,
    taskId: taskAId,
    proofSha256: proofASha256,
  });

  await store.recordProof(taskAId, {
    proofUrl: proofAUrl,
    proofSha256: proofASha256,
    proofNotes: "Final render uploaded with color grade and captions.",
    proofTxHash: proofATx.txHash,
  });

  console.log(`  Proof URL            : ${proofAUrl}`);
  console.log(`  Proof SHA-256        : ${proofASha256}`);
  console.log(`  Proof Anchor TX Hash : ${proofATx.txHash}`);
  console.log(`  Explorer             : ${txExplorerUrl(proofATx.txHash)}`);
  console.log("");

  console.log("[4/5] Flow A: Brand approves proof -> Escrow claims balance & releases 25 XLM to Creator...");
  const releaseATx = await client.releaseRewardToCreator({
    escrowKeypair: escrow,
    creatorPublicKey: creator.publicKey(),
    balanceId: lockA.claimableBalanceId,
    amountXlm: 25,
    proofSha256: proofASha256,
  });

  await store.recordApprovalRelease(taskAId, {
    settlementTxHash: releaseATx.txHash,
    reviewerNotes: "SHA-256 verified and deliverable meets campaign brief.",
  });

  console.log(`  Release TX Hash      : ${releaseATx.txHash}`);
  console.log(`  Explorer             : ${txExplorerUrl(releaseATx.txHash)}`);
  console.log("");

  // 3. FLOW B: Lock Reward -> Submit Proof -> Reject & Refund
  console.log("[5/5] Flow B (Reject -> Refund): Brand locks 15 XLM, Creator submits invalid proof, Brand rejects & refunds...");
  const taskBId = generateTaskId();
  const lockB = await client.createEscrowClaimableBalance({
    brandKeypair: brand,
    escrowPublicKey: escrow.publicKey(),
    amountXlm: 15,
    deadlineUnix,
    taskId: taskBId,
  });

  await store.createLockedTask({
    id: taskBId,
    title: "Sponsored X Thread + Banner",
    description: "Publish 5-post technical thread with verified campaign banner.",
    rewardXlm: 15,
    brandPublicKey: brand.publicKey(),
    creatorPublicKey: creator.publicKey(),
    escrowPublicKey: escrow.publicKey(),
    deadlineUnix,
    claimableBalanceId: lockB.claimableBalanceId,
    lockTxHash: lockB.txHash,
  });

  const proofBUrl = "https://cdn.example.com/deliverables/draft-incomplete.png";
  const proofBSha256 = computeProofSha256({
    taskId: taskBId,
    proofUrl: proofBUrl,
    content: "draft-only-missing-thread-posts",
  });

  const proofBTx = await client.anchorProofOnChain({
    creatorKeypair: creator,
    taskId: taskBId,
    proofSha256: proofBSha256,
  });

  await store.recordProof(taskBId, {
    proofUrl: proofBUrl,
    proofSha256: proofBSha256,
    proofNotes: "Draft banner only.",
    proofTxHash: proofBTx.txHash,
  });

  const refundBTx = await client.refundRewardToBrand({
    escrowKeypair: escrow,
    brandPublicKey: brand.publicKey(),
    balanceId: lockB.claimableBalanceId,
    amountXlm: 15,
    taskId: taskBId,
  });

  await store.recordRejectionRefund(taskBId, {
    settlementTxHash: refundBTx.txHash,
    reason: "Deliverable incomplete: missing published thread posts.",
  });

  console.log(`  Task B ID            : ${taskBId}`);
  console.log(`  Claimable Balance ID : ${lockB.claimableBalanceId}`);
  console.log(`  Lock TX Hash         : ${lockB.txHash}`);
  console.log(`  Proof Anchor TX Hash : ${proofBTx.txHash}`);
  console.log(`  Refund TX Hash       : ${refundBTx.txHash}`);
  console.log(`  Explorer (Refund)    : ${txExplorerUrl(refundBTx.txHash)}`);
  console.log("");

  const [brandBalance, creatorBalance, escrowBalance] = await Promise.all([
    client.getNativeBalance(brand.publicKey()),
    client.getNativeBalance(creator.publicKey()),
    client.getNativeBalance(escrow.publicKey()),
  ]);

  const summary = {
    executedAt: new Date().toISOString(),
    network: "Stellar Testnet",
    horizonUrl: CONFIG.horizonUrl,
    accounts: {
      brand: {
        publicKey: brand.publicKey(),
        balanceXlm: brandBalance,
        friendbotTxHash: brandFund.txHash,
        explorerUrl: accountExplorerUrl(brand.publicKey()),
      },
      creator: {
        publicKey: creator.publicKey(),
        balanceXlm: creatorBalance,
        friendbotTxHash: creatorFund.txHash,
        explorerUrl: accountExplorerUrl(creator.publicKey()),
      },
      escrow: {
        publicKey: escrow.publicKey(),
        balanceXlm: escrowBalance,
        friendbotTxHash: escrowFund.txHash,
        explorerUrl: accountExplorerUrl(escrow.publicKey()),
      },
    },
    tasks: store.listTasks(),
  };

  const outPath = resolve("public/demo-output.json");
  await writeFile(outPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  console.log("=== Final Balances (Testnet) ===");
  console.log(`  Brand   : ${brandBalance} XLM`);
  console.log(`  Creator : ${creatorBalance} XLM`);
  console.log(`  Escrow  : ${escrowBalance} XLM`);
  console.log("");
  console.log(`Saved full run transcript to ${outPath}`);
}

runDemo().catch((err) => {
  console.error("Demo failed:", err?.response?.data || err);
  process.exit(1);
});
