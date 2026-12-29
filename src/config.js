export const CONFIG = Object.freeze({
  horizonUrl: process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org",
  friendbotUrl: process.env.STELLAR_FRIENDBOT_URL || "https://friendbot.stellar.org",
  explorerTxBaseUrl: "https://stellar.expert/explorer/testnet/tx/",
  explorerAccountBaseUrl: "https://stellar.expert/explorer/testnet/account/",
  networkPassphrase: "Test SDF Network ; September 2015",
  defaultPort: Number(process.env.PORT || 3000),
  defaultDeadlineSeconds: 3600,
  txTimeoutSeconds: 60,
});

export function txExplorerUrl(hash) {
  return `${CONFIG.explorerTxBaseUrl}${hash}`;
}

export function accountExplorerUrl(publicKey) {
  return `${CONFIG.explorerAccountBaseUrl}${publicKey}`;
}
