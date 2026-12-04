import 'dotenv/config';

const env = (k, d) => process.env[k] ?? d;

export const config = Object.freeze({
  port: Number(env('PORT', 4000)),
  horizonUrl: env('HORIZON_URL', 'https://horizon-testnet.stellar.org'),
  rpcUrl: env('SOROBAN_RPC_URL', 'https://soroban-testnet.stellar.org'),
  networkPassphrase: env('NETWORK_PASSPHRASE', 'Test SDF Network ; September 2015'),
  usdcSacId: env('USDC_SAC_ID', 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'),
  usdcCode: env('USDC_ASSET_CODE', 'USDC'),
  usdcIssuer: env('USDC_ASSET_ISSUER', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
  contractId: env('ORACLE_CONTRACT_ID', ''),
  platformSecret: env('PLATFORM_SECRET', ''),
  platformAddress: env('PLATFORM_ADDRESS', ''),
  quorumSize: Number(env('QUORUM_SIZE', 3)),
  quorumTimeoutMs: Number(env('QUORUM_TIMEOUT_MS', 45000)),
  minConfidence: Number(env('MIN_CONFIDENCE', 0.6)),
  anthropicApiKey: env('ANTHROPIC_API_KEY', ''),
  anthropicModel: env('ANTHROPIC_MODEL', 'claude-sonnet-5-5'),
  pendingTtlMs: Number(env('PENDING_QUESTION_TTL_MS', 600000)),
  priceStroops: 2_500_000n, // 0.25 USDC at 7 decimals
  priceDisplay: '0.25',
});
