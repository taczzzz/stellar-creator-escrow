import {
  Asset,
  BASE_FEE,
  Claimant,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { CONFIG } from "./config.js";
import { formatXlmAmount } from "./escrow-store.js";
import { normalizeSha256 } from "./proof.js";

export function extractClaimableBalanceId(tx, submitResult, opIndex = 0) {
  if (typeof tx.getClaimableBalanceId === "function") {
    return tx.getClaimableBalanceId(opIndex);
  }
  if (submitResult?.result_xdr) {
    const txResult = xdr.TransactionResult.fromXDR(submitResult.result_xdr, "base64");
    const opResults = txResult.result().results();
    const cbResult = opResults[opIndex].tr().createClaimableBalanceResult();
    return cbResult.balanceId().toXDR("hex");
  }
  throw new Error("Could not extract Claimable Balance ID from transaction result");
}

export class StellarEscrowClient {
  constructor(horizonUrl = CONFIG.horizonUrl) {
    this.horizonUrl = horizonUrl;
    this.server = new Horizon.Server(horizonUrl);
  }

  generateKeypair() {
    return Keypair.random();
  }

  keypairFromSecret(secret) {
    return Keypair.fromSecret(secret);
  }

  async fetchFee() {
    try {
      const fee = await this.server.fetchBaseFee();
      return String(Math.max(Number(fee), Number(BASE_FEE)));
    } catch {
      return String(BASE_FEE);
    }
  }

  async fundWithFriendbot(publicKey) {
    const url = `${CONFIG.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`Friendbot funding failed for ${publicKey} (${res.status}): ${detail}`);
    }
    const data = await res.json();
    return {
      publicKey,
      txHash: data.hash,
      ledger: data.ledger,
    };
  }

  async getNativeBalance(publicKey) {
    const account = await this.server.loadAccount(publicKey);
    const native = account.balances.find((b) => b.asset_type === "native");
    return native ? native.balance : "0.0000000";
  }

  /**
   * Brand locks XLM reward inside a Stellar Claimable Balance:
   * - Escrow agent can claim before deadlineUnix to execute release or refund.
   * - Brand can reclaim after deadlineUnix as an on-chain timeout safety net.
   */
  async createEscrowClaimableBalance({
    brandKeypair,
    escrowPublicKey,
    amountXlm,
    deadlineUnix,
    taskId,
  }) {
    const formattedAmount = formatXlmAmount(amountXlm);
    const deadlineStr = String(Math.floor(Number(deadlineUnix)));
    const brandAccount = await this.server.loadAccount(brandKeypair.publicKey());
    const fee = await this.fetchFee();

    const claimants = [
      new Claimant(escrowPublicKey, Claimant.predicateBeforeAbsoluteTime(deadlineStr)),
      new Claimant(
        brandKeypair.publicKey(),
        Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(deadlineStr)),
      ),
    ];

    const tx = new TransactionBuilder(brandAccount, {
      fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.createClaimableBalance({
          asset: Asset.native(),
          amount: formattedAmount,
          claimants,
        }),
      )
      .addMemo(Memo.text(`ESCROW:${taskId}`.slice(0, 28)))
      .setTimeout(CONFIG.txTimeoutSeconds)
      .build();

    tx.sign(brandKeypair);
    const result = await this.server.submitTransaction(tx);
    const claimableBalanceId = extractClaimableBalanceId(tx, result, 0);

    return {
      txHash: result.hash,
      ledger: result.ledger,
      claimableBalanceId,
      amountXlm: formattedAmount,
      deadlineUnix: Number(deadlineStr),
    };
  }

  /**
   * Creator anchors proof SHA-256 hash on-chain using ManageData + Memo.hash.
   */
  async anchorProofOnChain({ creatorKeypair, taskId, proofSha256 }) {
    const normalizedHash = normalizeSha256(proofSha256);
    const creatorAccount = await this.server.loadAccount(creatorKeypair.publicKey());
    const fee = await this.fetchFee();
    const dataKey = `proof:${taskId}`.slice(0, 64);

    const tx = new TransactionBuilder(creatorAccount, {
      fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.manageData({
          name: dataKey,
          value: Buffer.from(normalizedHash, "hex"),
        }),
      )
      .addMemo(Memo.hash(normalizedHash))
      .setTimeout(CONFIG.txTimeoutSeconds)
      .build();

    tx.sign(creatorKeypair);
    const result = await this.server.submitTransaction(tx);

    return {
      txHash: result.hash,
      ledger: result.ledger,
      dataKey,
      proofSha256: normalizedHash,
    };
  }

  /**
   * Approve -> Release: atomically claims the locked Claimable Balance and pays the Creator,
   * tagging the settlement transaction with Memo.hash(proofSha256).
   */
  async releaseRewardToCreator({
    escrowKeypair,
    creatorPublicKey,
    balanceId,
    amountXlm,
    proofSha256,
  }) {
    const formattedAmount = formatXlmAmount(amountXlm);
    const normalizedHash = normalizeSha256(proofSha256);
    const escrowAccount = await this.server.loadAccount(escrowKeypair.publicKey());
    const fee = await this.fetchFee();

    const tx = new TransactionBuilder(escrowAccount, {
      fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.claimClaimableBalance({
          balanceId,
        }),
      )
      .addOperation(
        Operation.payment({
          destination: creatorPublicKey,
          asset: Asset.native(),
          amount: formattedAmount,
        }),
      )
      .addMemo(Memo.hash(normalizedHash))
      .setTimeout(CONFIG.txTimeoutSeconds)
      .build();

    tx.sign(escrowKeypair);
    const result = await this.server.submitTransaction(tx);

    return {
      txHash: result.hash,
      ledger: result.ledger,
      amountXlm: formattedAmount,
    };
  }

  /**
   * Reject -> Refund: atomically claims the locked Claimable Balance and refunds the Brand.
   */
  async refundRewardToBrand({
    escrowKeypair,
    brandPublicKey,
    balanceId,
    amountXlm,
    taskId,
  }) {
    const formattedAmount = formatXlmAmount(amountXlm);
    const escrowAccount = await this.server.loadAccount(escrowKeypair.publicKey());
    const fee = await this.fetchFee();

    const tx = new TransactionBuilder(escrowAccount, {
      fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.claimClaimableBalance({
          balanceId,
        }),
      )
      .addOperation(
        Operation.payment({
          destination: brandPublicKey,
          asset: Asset.native(),
          amount: formattedAmount,
        }),
      )
      .addMemo(Memo.text(`REFUND:${taskId}`.slice(0, 28)))
      .setTimeout(CONFIG.txTimeoutSeconds)
      .build();

    tx.sign(escrowKeypair);
    const result = await this.server.submitTransaction(tx);

    return {
      txHash: result.hash,
      ledger: result.ledger,
      amountXlm: formattedAmount,
    };
  }

  /**
   * Timeout safety net: Brand directly reclaims an expired Claimable Balance after deadlineUnix.
   */
  async reclaimExpiredByBrand({ brandKeypair, balanceId, taskId }) {
    const brandAccount = await this.server.loadAccount(brandKeypair.publicKey());
    const fee = await this.fetchFee();

    const tx = new TransactionBuilder(brandAccount, {
      fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.claimClaimableBalance({
          balanceId,
        }),
      )
      .addMemo(Memo.text(`EXPIRE:${taskId}`.slice(0, 28)))
      .setTimeout(CONFIG.txTimeoutSeconds)
      .build();

    tx.sign(brandKeypair);
    const result = await this.server.submitTransaction(tx);

    return {
      txHash: result.hash,
      ledger: result.ledger,
    };
  }

  async fetchTransaction(txHash) {
    return this.server.transactions().transaction(txHash).call();
  }
}
