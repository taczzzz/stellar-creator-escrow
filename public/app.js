const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx/";

const statusBanner = document.getElementById("statusBanner");
const walletsGrid = document.getElementById("walletsGrid");
const tasksList = document.getElementById("tasksList");
const bootstrapBtn = document.getElementById("bootstrapBtn");
const refreshBtn = document.getElementById("refreshBtn");
const createTaskForm = document.getElementById("createTaskForm");
const hashInput = document.getElementById("hashInput");
const hashOutput = document.getElementById("hashOutput");
const computeHashBtn = document.getElementById("computeHashBtn");
const txInspectInput = document.getElementById("txInspectInput");
const txInspectBtn = document.getElementById("txInspectBtn");
const txInspectResult = document.getElementById("txInspectResult");

function showBanner(message, type = "success") {
  statusBanner.textContent = message;
  statusBanner.className = `banner ${type}`;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderWallets(data) {
  if (!data?.initialized || !data.wallets) {
    walletsGrid.innerHTML =
      '<p class="muted">Click <strong>Fund Testnet Wallets (Friendbot)</strong> to generate and fund Brand, Creator, and Escrow accounts.</p>';
    return;
  }
  const entries = [
    ["Brand (Sponsor)", data.wallets.brand],
    ["Creator (Recipient)", data.wallets.creator],
    ["Escrow Agent", data.wallets.escrow],
  ];
  walletsGrid.innerHTML = entries
    .map(
      ([label, w]) => `
      <div class="wallet-box">
        <div class="wallet-role">${escapeHtml(label)}</div>
        <div class="wallet-balance">${Number(w.balanceXlm).toFixed(2)} XLM</div>
        <div class="mono"><a href="${escapeHtml(w.explorerUrl)}" target="_blank" rel="noreferrer">${escapeHtml(w.publicKey)}</a></div>
      </div>`,
    )
    .join("");
}

function txLink(hash) {
  if (!hash) return '<span class="muted">Pending</span>';
  return `<a class="mono" href="${EXPLORER_TX}${encodeURIComponent(hash)}" target="_blank" rel="noreferrer">${escapeHtml(hash)}</a>`;
}

function renderTasks(tasks) {
  if (!tasks?.length) {
    tasksList.innerHTML =
      '<p class="muted">No escrow tasks yet. Lock a reward above or run <code>npm run demo</code>.</p>';
    return;
  }

  tasksList.innerHTML = tasks
    .map((task) => {
      const proofSection = task.proof
        ? `
          <div><strong>Proof URL:</strong> <a href="${escapeHtml(task.proof.url)}" target="_blank" rel="noreferrer">${escapeHtml(task.proof.url)}</a></div>
          <div><strong>Proof SHA-256:</strong> <span class="mono">${escapeHtml(task.proof.sha256)}</span></div>
        `
        : "";

      const decisionSection = task.decision
        ? `<div><strong>Decision:</strong> ${escapeHtml(task.decision.outcome)} — ${escapeHtml(task.decision.notes || "No notes")}</div>`
        : "";

      const lockActions =
        task.status === "LOCKED"
          ? `
            <form class="stack proof-form" data-task-id="${escapeHtml(task.id)}">
              <div class="row">
                <input name="proofUrl" type="url" required placeholder="https://example.com/deliverable.mp4" />
                <input name="proofNotes" type="text" placeholder="Optional deliverable notes / digest payload" />
                <button type="submit" class="btn btn-primary">Submit Proof + SHA-256</button>
              </div>
            </form>
          `
          : "";

      const reviewActions =
        task.status === "PROOF_SUBMITTED"
          ? `
            <div class="actions">
              <button class="btn btn-success approve-btn" data-task-id="${escapeHtml(task.id)}">Approve &amp; Release XLM</button>
              <button class="btn btn-danger reject-btn" data-task-id="${escapeHtml(task.id)}">Reject &amp; Refund Brand</button>
            </div>
          `
          : "";

      return `
        <article class="task-card">
          <div class="task-top">
            <div>
              <strong>${escapeHtml(task.title)}</strong>
              <span class="muted mono">(${escapeHtml(task.id)})</span>
            </div>
            <span class="status-pill status-${escapeHtml(task.status)}">${escapeHtml(task.status)}</span>
          </div>
          <p class="muted">${escapeHtml(task.description || "No brief provided.")}</p>
          <div class="meta-list">
            <div><strong>Reward:</strong> ${escapeHtml(task.rewardXlm)} XLM</div>
            <div><strong>Claimable Balance ID:</strong> <span class="mono">${escapeHtml(task.claimableBalanceId)}</span></div>
            <div><strong>Lock TX:</strong> ${txLink(task.transactions?.lockTxHash)}</div>
            <div><strong>Proof Anchor TX:</strong> ${txLink(task.transactions?.proofTxHash)}</div>
            <div><strong>Settlement TX:</strong> ${txLink(task.transactions?.settlementTxHash)}</div>
            ${proofSection}
            ${decisionSection}
          </div>
          ${lockActions}
          ${reviewActions}
        </article>
      `;
    })
    .join("");
}

async function refreshAll() {
  try {
    const [walletData, taskData] = await Promise.all([api("/api/wallets"), api("/api/tasks")]);
    renderWallets(walletData);
    renderTasks(taskData.tasks);
  } catch (err) {
    // Fallback: if opened as a static file with demo-output.json alongside it
    try {
      const demoRes = await fetch("./demo-output.json");
      if (demoRes.ok) {
        const demo = await demoRes.json();
        renderWallets({ initialized: true, wallets: demo.accounts });
        renderTasks(demo.tasks);
        showBanner("Loaded read-only demo-output.json from `npm run demo`.", "success");
        return;
      }
    } catch {
      // ignore fallback error
    }
    showBanner(`API unavailable (${err.message}). Start the server with \`npm start\`.`, "error");
  }
}

bootstrapBtn.addEventListener("click", async () => {
  bootstrapBtn.disabled = true;
  showBanner("Funding Brand, Creator, and Escrow accounts via Stellar Friendbot...");
  try {
    const data = await api("/api/wallets/bootstrap", { method: "POST" });
    renderWallets(data);
    showBanner("Testnet wallets funded via Friendbot!", "success");
  } catch (err) {
    showBanner(err.message, "error");
  } finally {
    bootstrapBtn.disabled = false;
  }
});

refreshBtn.addEventListener("click", () => refreshAll());

createTaskForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = createTaskForm.querySelector("button[type=submit]");
  btn.disabled = true;
  showBanner("Creating Stellar Claimable Balance on Testnet...");
  try {
    await api("/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: document.getElementById("taskTitle").value,
        description: document.getElementById("taskDesc").value,
        rewardXlm: Number(document.getElementById("taskReward").value),
        deadlineSeconds: Number(document.getElementById("taskDeadline").value),
      }),
    });
    createTaskForm.reset();
    document.getElementById("taskReward").value = "25";
    document.getElementById("taskDeadline").value = "3600";
    await refreshAll();
    showBanner("Reward locked in Stellar Claimable Balance!", "success");
  } catch (err) {
    showBanner(err.message, "error");
  } finally {
    btn.disabled = false;
  }
});

tasksList.addEventListener("submit", async (e) => {
  const form = e.target.closest(".proof-form");
  if (!form) return;
  e.preventDefault();
  const taskId = form.dataset.taskId;
  const formData = new FormData(form);
  const btn = form.querySelector("button[type=submit]");
  btn.disabled = true;
  showBanner(`Anchoring SHA-256 proof on-chain for ${taskId}...`);
  try {
    await api(`/api/tasks/${encodeURIComponent(taskId)}/proof`, {
      method: "POST",
      body: JSON.stringify({
        proofUrl: formData.get("proofUrl"),
        proofNotes: formData.get("proofNotes"),
      }),
    });
    await refreshAll();
    showBanner(`Proof anchored on Stellar Testnet for ${taskId}!`, "success");
  } catch (err) {
    showBanner(err.message, "error");
  } finally {
    btn.disabled = false;
  }
});

tasksList.addEventListener("click", async (e) => {
  const approveBtn = e.target.closest(".approve-btn");
  if (approveBtn) {
    const taskId = approveBtn.dataset.taskId;
    approveBtn.disabled = true;
    showBanner(`Approving proof and releasing XLM to Creator for ${taskId}...`);
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}/approve`, {
        method: "POST",
        body: JSON.stringify({ reviewerNotes: "Approved via Static UI" }),
      });
      await refreshAll();
      showBanner(`Reward released to Creator for ${taskId}!`, "success");
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      approveBtn.disabled = false;
    }
    return;
  }

  const rejectBtn = e.target.closest(".reject-btn");
  if (rejectBtn) {
    const taskId = rejectBtn.dataset.taskId;
    rejectBtn.disabled = true;
    showBanner(`Rejecting proof and refunding XLM to Brand for ${taskId}...`);
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Rejected via Static UI" }),
      });
      await refreshAll();
      showBanner(`Reward refunded to Brand for ${taskId}!`, "success");
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      rejectBtn.disabled = false;
    }
  }
});

computeHashBtn.addEventListener("click", async () => {
  const text = hashInput.value.trim();
  if (!text) {
    hashOutput.textContent = "Enter text or URL first";
    return;
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  hashOutput.textContent = hex;
});

txInspectBtn.addEventListener("click", async () => {
  const hash = txInspectInput.value.trim();
  if (!hash) return;
  txInspectResult.classList.remove("hidden");
  txInspectResult.textContent = "Querying Horizon Testnet...";
  try {
    const res = await fetch(`${HORIZON_TESTNET}/transactions/${encodeURIComponent(hash)}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || `Horizon error (${res.status})`);
    }
    txInspectResult.textContent = JSON.stringify(
      {
        hash: data.hash,
        ledger: data.ledger,
        successful: data.successful,
        created_at: data.created_at,
        source_account: data.source_account,
        memo_type: data.memo_type,
        memo: data.memo,
        operation_count: data.operation_count,
      },
      null,
      2,
    );
  } catch (err) {
    txInspectResult.textContent = `Error: ${err.message}`;
  }
});

refreshAll();
