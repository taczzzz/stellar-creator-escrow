import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { accountExplorerUrl, CONFIG, txExplorerUrl } from "./config.js";
import { EscrowStore, generateTaskId } from "./escrow-store.js";
import { computeProofSha256, normalizeProofUrl, normalizeSha256 } from "./proof.js";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON request body");
  }
}

export function createAppServer({
  store,
  stellarClient,
  publicDir = resolve("public"),
  initialActors = null,
}) {
  let actors = initialActors;

  async function ensureActors() {
    if (!actors) {
      throw new Error("Wallets not initialized. Call POST /api/wallets/bootstrap first.");
    }
    return actors;
  }

  async function serializeWallets() {
    if (!actors) return { initialized: false, wallets: null };
    const [brandBalance, creatorBalance, escrowBalance] = await Promise.all([
      stellarClient.getNativeBalance(actors.brand.publicKey()),
      stellarClient.getNativeBalance(actors.creator.publicKey()),
      stellarClient.getNativeBalance(actors.escrow.publicKey()),
    ]);
    return {
      initialized: true,
      wallets: {
        brand: {
          publicKey: actors.brand.publicKey(),
          balanceXlm: brandBalance,
          explorerUrl: accountExplorerUrl(actors.brand.publicKey()),
        },
        creator: {
          publicKey: actors.creator.publicKey(),
          balanceXlm: creatorBalance,
          explorerUrl: accountExplorerUrl(actors.creator.publicKey()),
        },
        escrow: {
          publicKey: actors.escrow.publicKey(),
          balanceXlm: escrowBalance,
          explorerUrl: accountExplorerUrl(actors.escrow.publicKey()),
        },
      },
    };
  }

  function enrichTask(task) {
    return {
      ...task,
      explorerLinks: {
        lock: task.transactions.lockTxHash ? txExplorerUrl(task.transactions.lockTxHash) : null,
        proof: task.transactions.proofTxHash ? txExplorerUrl(task.transactions.proofTxHash) : null,
        settlement: task.transactions.settlementTxHash
          ? txExplorerUrl(task.transactions.settlementTxHash)
          : null,
      },
    };
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const { pathname } = url;

      if (req.method === "GET" && pathname === "/api/health") {
        return sendJson(res, 200, {
          ok: true,
          network: "Stellar Testnet",
          horizonUrl: CONFIG.horizonUrl,
        });
      }

      if (req.method === "GET" && pathname === "/api/wallets") {
        return sendJson(res, 200, await serializeWallets());
      }

      if (req.method === "POST" && pathname === "/api/wallets/bootstrap") {
        const brand = stellarClient.generateKeypair();
        const creator = stellarClient.generateKeypair();
        const escrow = stellarClient.generateKeypair();
        const [brandFund, creatorFund, escrowFund] = await Promise.all([
          stellarClient.fundWithFriendbot(brand.publicKey()),
          stellarClient.fundWithFriendbot(creator.publicKey()),
          stellarClient.fundWithFriendbot(escrow.publicKey()),
        ]);
        actors = { brand, creator, escrow };
        const state = await serializeWallets();
        return sendJson(res, 201, {
          ...state,
          fundingTxs: {
            brand: brandFund.txHash,
            creator: creatorFund.txHash,
            escrow: escrowFund.txHash,
          },
        });
      }

      if (req.method === "GET" && pathname === "/api/tasks") {
        return sendJson(res, 200, {
          tasks: store.listTasks().map(enrichTask),
        });
      }

      if (req.method === "POST" && pathname === "/api/tasks") {
        const current = await ensureActors();
        const body = await readJsonBody(req);
        const taskId = generateTaskId();
        const deadlineSeconds = Number(body.deadlineSeconds || CONFIG.defaultDeadlineSeconds);
        const deadlineUnix = Math.floor(Date.now() / 1000) + deadlineSeconds;

        const lockResult = await stellarClient.createEscrowClaimableBalance({
          brandKeypair: current.brand,
          escrowPublicKey: current.escrow.publicKey(),
          amountXlm: body.rewardXlm,
          deadlineUnix,
          taskId,
        });

        const task = await store.createLockedTask({
          id: taskId,
          title: body.title,
          description: body.description,
          rewardXlm: body.rewardXlm,
          brandPublicKey: current.brand.publicKey(),
          creatorPublicKey: current.creator.publicKey(),
          escrowPublicKey: current.escrow.publicKey(),
          deadlineUnix,
          claimableBalanceId: lockResult.claimableBalanceId,
          lockTxHash: lockResult.txHash,
        });

        return sendJson(res, 201, { task: enrichTask(task) });
      }

      const proofMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/proof$/);
      if (req.method === "POST" && proofMatch) {
        const current = await ensureActors();
        const taskId = decodeURIComponent(proofMatch[1]);
        const body = await readJsonBody(req);
        const proofUrl = normalizeProofUrl(body.proofUrl);
        const proofSha256 = body.proofSha256
          ? normalizeSha256(body.proofSha256)
          : computeProofSha256({
              taskId,
              proofUrl,
              content: body.proofContent || body.proofNotes || "",
            });

        const anchorResult = await stellarClient.anchorProofOnChain({
          creatorKeypair: current.creator,
          taskId,
          proofSha256,
        });

        const task = await store.recordProof(taskId, {
          proofUrl,
          proofSha256,
          proofNotes: body.proofNotes || "",
          proofTxHash: anchorResult.txHash,
        });

        return sendJson(res, 200, { task: enrichTask(task) });
      }

      const approveMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/approve$/);
      if (req.method === "POST" && approveMatch) {
        const current = await ensureActors();
        const taskId = decodeURIComponent(approveMatch[1]);
        const existing = store.getTask(taskId);
        const body = await readJsonBody(req);

        if (!existing.proof?.sha256) {
          return sendJson(res, 400, { error: "Task has no submitted proof to approve" });
        }

        const releaseResult = await stellarClient.releaseRewardToCreator({
          escrowKeypair: current.escrow,
          creatorPublicKey: existing.creatorPublicKey,
          balanceId: existing.claimableBalanceId,
          amountXlm: existing.rewardXlm,
          proofSha256: existing.proof.sha256,
        });

        const task = await store.recordApprovalRelease(taskId, {
          settlementTxHash: releaseResult.txHash,
          reviewerNotes: body.reviewerNotes || "",
        });

        return sendJson(res, 200, { task: enrichTask(task) });
      }

      const rejectMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/reject$/);
      if (req.method === "POST" && rejectMatch) {
        const current = await ensureActors();
        const taskId = decodeURIComponent(rejectMatch[1]);
        const existing = store.getTask(taskId);
        const body = await readJsonBody(req);

        const refundResult = await stellarClient.refundRewardToBrand({
          escrowKeypair: current.escrow,
          brandPublicKey: existing.brandPublicKey,
          balanceId: existing.claimableBalanceId,
          amountXlm: existing.rewardXlm,
          taskId,
        });

        const task = await store.recordRejectionRefund(taskId, {
          settlementTxHash: refundResult.txHash,
          reason: body.reason || "Proof rejected by brand",
        });

        return sendJson(res, 200, { task: enrichTask(task) });
      }

      if (req.method === "GET" && pathname === "/api/demo-output") {
        try {
          const raw = await readFile(join(publicDir, "demo-output.json"), "utf8");
          return sendJson(res, 200, JSON.parse(raw));
        } catch {
          return sendJson(res, 404, {
            error: "No demo-output.json found yet. Run `npm run demo` first.",
          });
        }
      }

      // Serve Static UI assets from publicDir
      if (req.method === "GET") {
        const safeRelPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const targetPath = resolve(publicDir, safeRelPath);
        if (!targetPath.startsWith(resolve(publicDir))) {
          return sendJson(res, 403, { error: "Forbidden" });
        }
        try {
          const content = await readFile(targetPath);
          const mime = MIME_TYPES[extname(targetPath)] || "application/octet-stream";
          res.writeHead(200, { "content-type": mime });
          return res.end(content);
        } catch {
          return sendJson(res, 404, { error: "Not found" });
        }
      }

      return sendJson(res, 405, { error: "Method not allowed" });
    } catch (err) {
      return sendJson(res, 400, { error: err?.message || "Request failed" });
    }
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const { StellarEscrowClient } = await import("./stellar-client.js");
  const store = new EscrowStore(resolve("data/escrow-tasks.json"));
  await store.load();
  const stellarClient = new StellarEscrowClient();
  const server = createAppServer({ store, stellarClient });
  server.listen(CONFIG.defaultPort, () => {
    console.log(`Stellar Creator Escrow UI running at http://localhost:${CONFIG.defaultPort}`);
  });
}
