import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { normalizeProofUrl, normalizeSha256 } from "./proof.js";

export const TASK_STATUS = Object.freeze({
  LOCKED: "LOCKED",
  PROOF_SUBMITTED: "PROOF_SUBMITTED",
  RELEASED: "RELEASED",
  REFUNDED: "REFUNDED",
});

/**
 * Formats and validates a positive XLM reward amount to 7 decimal places (Stellar stroop precision).
 */
export function formatXlmAmount(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("Reward amount must be a positive number");
  }
  return num.toFixed(7);
}

/**
 * Generates a short URL-safe task ID that fits cleanly inside Stellar Memo.text (<= 28 bytes).
 */
export function generateTaskId() {
  return `tsk_${randomBytes(5).toString("hex")}`;
}

export class EscrowStore {
  constructor(filePath = null) {
    this.filePath = filePath;
    this.tasks = new Map();
  }

  async load() {
    if (!this.filePath) return;
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      this.tasks.clear();
      for (const task of parsed.tasks || []) {
        this.tasks.set(task.id, task);
      }
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }

  async save() {
    if (!this.filePath) return;
    await mkdir(dirname(this.filePath), { recursive: true });
    const payload = {
      updatedAt: new Date().toISOString(),
      tasks: this.listTasks(),
    };
    await writeFile(this.filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }

  listTasks() {
    return Array.from(this.tasks.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  getTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }
    return task;
  }

  async createLockedTask({
    id = generateTaskId(),
    title,
    description = "",
    rewardXlm,
    brandPublicKey,
    creatorPublicKey,
    escrowPublicKey,
    deadlineUnix,
    claimableBalanceId,
    lockTxHash,
  }) {
    if (!title || typeof title !== "string" || !title.trim()) {
      throw new Error("Task title is required");
    }
    if (!claimableBalanceId || !lockTxHash) {
      throw new Error("claimableBalanceId and lockTxHash are required");
    }
    const now = new Date().toISOString();
    const task = {
      id,
      title: title.trim(),
      description: String(description || "").trim(),
      rewardXlm: formatXlmAmount(rewardXlm),
      brandPublicKey,
      creatorPublicKey,
      escrowPublicKey,
      deadlineUnix: Number(deadlineUnix),
      claimableBalanceId,
      status: TASK_STATUS.LOCKED,
      proof: null,
      decision: null,
      transactions: {
        lockTxHash,
        proofTxHash: null,
        settlementTxHash: null,
      },
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(id, task);
    await this.save();
    return task;
  }

  async recordProof(taskId, { proofUrl, proofSha256, proofNotes = "", proofTxHash }) {
    const task = this.getTask(taskId);
    if (task.status !== TASK_STATUS.LOCKED) {
      throw new Error(`Cannot submit proof when task status is ${task.status}`);
    }
    if (!proofTxHash) {
      throw new Error("proofTxHash is required");
    }
    task.proof = {
      url: normalizeProofUrl(proofUrl),
      sha256: normalizeSha256(proofSha256),
      notes: String(proofNotes || "").trim(),
      submittedAt: new Date().toISOString(),
    };
    task.transactions.proofTxHash = proofTxHash;
    task.status = TASK_STATUS.PROOF_SUBMITTED;
    task.updatedAt = new Date().toISOString();
    await this.save();
    return task;
  }

  async recordApprovalRelease(taskId, { settlementTxHash, reviewerNotes = "" }) {
    const task = this.getTask(taskId);
    if (task.status !== TASK_STATUS.PROOF_SUBMITTED) {
      throw new Error(`Cannot approve and release when task status is ${task.status}`);
    }
    if (!settlementTxHash) {
      throw new Error("settlementTxHash is required");
    }
    task.status = TASK_STATUS.RELEASED;
    task.decision = {
      outcome: "APPROVED",
      notes: String(reviewerNotes || "").trim(),
      decidedAt: new Date().toISOString(),
    };
    task.transactions.settlementTxHash = settlementTxHash;
    task.updatedAt = new Date().toISOString();
    await this.save();
    return task;
  }

  async recordRejectionRefund(taskId, { settlementTxHash, reason = "" }) {
    const task = this.getTask(taskId);
    if (
      task.status !== TASK_STATUS.PROOF_SUBMITTED &&
      task.status !== TASK_STATUS.LOCKED
    ) {
      throw new Error(`Cannot reject and refund when task status is ${task.status}`);
    }
    if (!settlementTxHash) {
      throw new Error("settlementTxHash is required");
    }
    task.status = TASK_STATUS.REFUNDED;
    task.decision = {
      outcome: "REJECTED",
      notes: String(reason || "").trim(),
      decidedAt: new Date().toISOString(),
    };
    task.transactions.settlementTxHash = settlementTxHash;
    task.updatedAt = new Date().toISOString();
    await this.save();
    return task;
  }
}
