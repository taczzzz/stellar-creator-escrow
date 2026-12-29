# Stellar Creator Task Escrow (Testnet)

A lightweight, verifiable **Creator Task Escrow** built for **Stellar Hacks: Full Orbit** (deadline: `2026-12-30 04:00 SGT`) using **Node.js 24**, **`@stellar/stellar-sdk`**, **Friendbot**, **Stellar Claimable Balances (CAP-23)**, and **SHA-256 on-chain proof anchoring**.

## How It Works

1. **Brand Locks Reward (Claimable Balance)**: The brand locks XLM in a Stellar Claimable Balance with two time-guarded claimants:
   - **Escrow Agent**: `BEFORE_ABSOLUTE_TIME(deadlineUnix)` — settles the task upon brand review.
   - **Brand (Timeout Safety Net)**: `NOT(BEFORE_ABSOLUTE_TIME(deadlineUnix))` — lets the brand directly reclaim funds if the deadline expires without settlement.
2. **Creator Submits Proof URL + SHA-256**: The creator submits a deliverable URL, computes a deterministic SHA-256 digest (`src/proof.js`), and anchors the 32-byte digest on-chain via `Operation.manageData` (`proof:<taskId>`) + `Memo.hash(proofSha256)`.
3. **Brand Reviews (Approve or Reject)**:
   - **Approve → Release**: Atomic 2-operation transaction (`claimClaimableBalance` + `payment` to Creator) tagged with `Memo.hash(proofSha256)`.
   - **Reject → Refund**: Atomic 2-operation transaction (`claimClaimableBalance` + `payment` back to Brand) tagged with `Memo.text("REFUND:<taskId>")`.

## Prerequisites

- **Node.js 24+** (`node -v`)
- Internet access to Stellar Testnet (`https://horizon-testnet.stellar.org` and `https://friendbot.stellar.org`) for `npm run demo` and live UI actions (`npm test` runs 100% offline).

## Quickstart

```bash
npm install
npm test
npm run demo
npm start
```

- `npm test` — Runs the unit and HTTP API test suite using Node's built-in `node:test` runner (no external test dependencies, works offline).
- `npm run demo` — Funds fresh Brand, Creator, and Escrow Testnet accounts via Friendbot, runs **both** Flow A (`Approve → Release`) and Flow B (`Reject → Refund`) on Stellar Testnet, prints all live transaction hashes and Stellar Expert links, and writes `public/demo-output.json`.
- `npm start` — Launches the Static UI and local escrow API server at `http://localhost:3000`.

## Project Structure

```text
stellar-creator-escrow/
├── package.json
├── README.md
├── DORAHACKS.md
├── src/
│   ├── config.js          # Horizon Testnet, Friendbot, and Stellar Expert URLs
│   ├── proof.js           # Proof URL validation & deterministic SHA-256 hashing
│   ├── escrow-store.js    # Task escrow state machine & JSON persistence
│   ├── stellar-client.js  # @stellar/stellar-sdk operations (Friendbot, Claimable Balances, ManageData)
│   ├── demo.js            # End-to-end live Stellar Testnet demo printing real tx hashes
│   └── server.js          # Zero-dependency Node HTTP server for Static UI + REST API
├── public/
│   ├── index.html         # Static UI dashboard + Web Crypto SHA-256 + Horizon TX inspector
│   ├── styles.css         # Dark-mode styling
│   └── app.js             # Frontend logic
└── test/
    ├── proof.test.js
    ├── escrow-store.test.js
    └── server.test.js
```

## Live Testnet Verification (Populate After Running `npm run demo`)

> Real Stellar Testnet hashes from `npm run demo` on 2026-12-29 (see `public/demo-output.json`).

| Step | Flow | Real Testnet Transaction Hash / ID |
| --- | --- | --- |
| Brand Friendbot Funding | Setup | ``437c38e34b76a177735723eca810508502fde95b19225fcb8824ba9b20455b0e`` |
| Creator Friendbot Funding | Setup | ``2f44577088b23a875f9a6a14d5be689759553cec699d2d6283236ddb7a27c9b5`` |
| Escrow Friendbot Funding | Setup | ``42e8f4b825e012ac5630425ec1ef40ca42c921c6042b509b810bbfd403b2b3c8`` |
| Lock 25 XLM Claimable Balance | Flow A (Approve → Release) | ``6cbfcbf1f26348f785bc6c3840875a3d32071004b12d592a7f94e291870b68ad`` |
| Anchor Proof SHA-256 (`manageData`) | Flow A (Approve → Release) | ``07dcd7e854b0c0debca1b8f9ea4ec1154a40229b3ef34b269734b6fe12eef22b`` |
| Approve & Release 25 XLM to Creator | Flow A (Approve → Release) | ``a78ea9852f7fd7bf9a2b201fd43661d121bf933d2eb07124033470f8062ed440`` |
| Lock 15 XLM Claimable Balance | Flow B (Reject → Refund) | ``2d0334c8cc5c0edaf701edb8092ba2d6df5c62187e9b4e5b0d488071e4a16651`` |
| Anchor Proof SHA-256 (`manageData`) | Flow B (Reject → Refund) | ``9da08e568fcf83c06c763b54216c3b26c926260472ddb20ee610ffeb62035b0b`` |
| Reject & Refund 15 XLM to Brand | Flow B (Reject → Refund) | ``78bbb2a564ad1209e5a73227a883100d4fc139ab7b8d131d221a4fda5fd49117`` |
