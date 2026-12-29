# DoraHacks Submission — Stellar Hacks: Full Orbit

> **Deadline:** `2026-12-30 04:00 SGT`  
> Real testnet hashes filled from demo run 2026-12-29.

---

## Project Name
**Stellar Creator Task Escrow**

## One-Line Tagline
Verifiable brand-to-creator task escrow on Stellar Testnet using Claimable Balances, SHA-256 proof anchoring, and atomic approve-release / reject-refund settlement.

## Problem
Freelance creators and brands routinely face a trust gap on short-form deliverables (videos, banners, threads, 3D assets):
- Creators risk delivering work without guaranteed payment.
- Brands risk paying upfront without verifiable proof of delivery.
- Traditional escrow platforms charge high fees (5–20%) and settle slowly across borders.

## Solution
**Stellar Creator Task Escrow** uses native Stellar Layer-1 primitives — **Claimable Balances (CAP-23)**, **Time-Locked Predicates**, **ManageData**, and **Memo.hash** — to make creator payouts fast, low-cost, and cryptographically auditable:
1. **Lock Reward**: Brand locks XLM in a Claimable Balance where the Escrow Agent can settle before the task deadline (`BEFORE_ABSOLUTE_TIME`) and the Brand retains a built-in on-chain timeout reclaim (`NOT(BEFORE_ABSOLUTE_TIME)`).
2. **Anchor Proof**: Creator submits a deliverable URL plus a deterministic SHA-256 hash anchored on-chain via `Operation.manageData` + `Memo.hash`.
3. **Atomic Settlement**:
   - **Approve → Release**: Claims the Claimable Balance and pays the Creator in one atomic transaction tagged with `Memo.hash(proofSha256)`.
   - **Reject → Refund**: Claims the Claimable Balance and refunds the Brand in one atomic transaction tagged with `Memo.text("REFUND:<taskId>")`.

## Technical Stack
- **Runtime:** Node.js 24 (ES Modules, zero framework bloat, built-in `node:http`, `node:crypto`, `node:test`)
- **Blockchain:** Stellar Testnet (`https://horizon-testnet.stellar.org`), Friendbot (`https://friendbot.stellar.org`), `@stellar/stellar-sdk`
- **Frontend:** Vanilla HTML/CSS/JS Static UI with Web Crypto SHA-256 calculator and direct Horizon Testnet transaction verifier

## How to Reproduce & Verify
```bash
git clone https://github.com/taczzzz/stellar-creator-escrow
cd stellar-creator-escrow
npm install
npm test
npm run demo
npm start
```
Open `http://localhost:3000` to interact with the Static UI or inspect any live Testnet transaction hash directly on Horizon.

## Live Stellar Testnet Evidence (`npm run demo`)
- **Brand Account:** ``GDAGVEO5PGYGC3C2DKYA2MCZEPKHOC4AOLQD75EP44OCEGA2H3DL4YG6``
- **Creator Account:** ``GD6G5X6KXQ2RSTBSD6T6RBNUUZQJVCYL6RZAA4UPMFNC74KELK3YOJEF``
- **Escrow Account:** ``GB63RU33HIDTJYXWXDCRXBRZLZCLAMNHOH5URE5HOJ45ETK24RVIQFKH``
- **Flow A — Lock 25 XLM TX:** ``6cbfcbf1f26348f785bc6c3840875a3d32071004b12d592a7f94e291870b68ad``
- **Flow A — Proof SHA-256 Anchor TX:** ``07dcd7e854b0c0debca1b8f9ea4ec1154a40229b3ef34b269734b6fe12eef22b``
- **Flow A — Approve & Release TX:** ``a78ea9852f7fd7bf9a2b201fd43661d121bf933d2eb07124033470f8062ed440``
- **Flow B — Lock 15 XLM TX:** ``2d0334c8cc5c0edaf701edb8092ba2d6df5c62187e9b4e5b0d488071e4a16651``
- **Flow B — Proof SHA-256 Anchor TX:** ``9da08e568fcf83c06c763b54216c3b26c926260472ddb20ee610ffeb62035b0b``
- **Flow B — Reject & Refund TX:** ``78bbb2a564ad1209e5a73227a883100d4fc139ab7b8d131d221a4fda5fd49117``
