import { Keypair, TransactionBuilder, Operation, Asset, BASE_FEE, Horizon, Contract, StrKey, nativeToScVal, Address } from '@stellar/stellar-sdk';
import { config } from './config.js';
import { server as rpcServer, u64Arg, pollTransaction } from './stellarClient.js';

const horizon = new Horizon.Server(config.horizonUrl);
const platform = () => Keypair.fromSecret(config.platformSecret);
const usdc = () => new Asset(config.usdcCode, config.usdcIssuer);
const FEE_BUMP_MAX = '2000000'; // 0.2 XLM ceiling per sponsored payment: bounds what one abusive call can cost us

export async function buildSponsoredOnboardTx(workerAddress) {
  if (!StrKey.isValidEd25519PublicKey(workerAddress)) throw httpError(400, 'invalid address');
  const exists = await horizon.loadAccount(workerAddress).then(() => true, (e) => {
    if (e?.response?.status === 404) return false;
    throw e;
  });
  const source = await horizon.loadAccount(config.platformAddress);
  const b = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: workerAddress }));
  if (!exists) b.addOperation(Operation.createAccount({ destination: workerAddress, startingBalance: '0' }));
  return b
    .addOperation(Operation.changeTrust({ asset: usdc(), source: workerAddress }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: workerAddress }))
    .setTimeout(300)
    .build()
    .toXDR();
}

export async function finalizeSponsoredOnboardTx(workerSignedXdr) {
  const tx = TransactionBuilder.fromXDR(workerSignedXdr, config.networkPassphrase);
  // Only co-sign the exact shape we build: platform-sourced sponsorship sandwich with a USDC trustline.
  const ops = tx.operations;
  const okShape = tx.source === config.platformAddress
    && ops[0]?.type === 'beginSponsoringFutureReserves'
    && ops.at(-1)?.type === 'endSponsoringFutureReserves'
    && ops.slice(1, -1).every((o) =>
      (o.type === 'createAccount' && o.startingBalance === '0.0000000')
      || (o.type === 'changeTrust' && o.line.code === config.usdcCode && o.line.issuer === config.usdcIssuer));
  if (!okShape || ops.length > 4) throw httpError(400, 'transaction is not a StellarSage onboarding transaction');
  tx.sign(platform());
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}

export async function feeBumpSubmitPayment(signedInnerXdr, payerAddress, questionId) {
  if (!StrKey.isValidEd25519PublicKey(payerAddress)) throw httpError(400, 'invalid payerAddress');
  if (!/^\d+$/.test(String(questionId))) throw httpError(400, 'invalid questionId');
  const inner = TransactionBuilder.fromXDR(signedInnerXdr, config.networkPassphrase);
  if (inner.innerTransaction) throw httpError(400, 'already a fee-bump transaction');
  if (inner.operations.length !== 1 || inner.operations[0].type !== 'invokeHostFunction') {
    throw httpError(400, 'must contain exactly one invokeHostFunction operation');
  }
  const expected = new Contract(config.contractId).call('submit',
    new Address(payerAddress).toScVal(), u64Arg(questionId), nativeToScVal(config.priceStroops, { type: 'i128' }));
  // Compare only the invoked function (contract + method + args); auth/footprint are filled in by simulation.
  const actualFn = inner.operations[0].func.toXDR('base64');
  const expectedFn = Operation.fromXDRObject(expected).func.toXDR('base64');
  if (actualFn !== expectedFn) throw httpError(400, 'transaction is not the expected submit() call');
  if (BigInt(inner.fee) > BigInt(FEE_BUMP_MAX)) throw httpError(400, 'inner fee too high');

  const bump = TransactionBuilder.buildFeeBumpTransaction(platform(), FEE_BUMP_MAX, inner, config.networkPassphrase);
  bump.sign(platform());
  const sent = await rpcServer.sendTransaction(bump);
  if (sent.status === 'ERROR') throw httpError(400, 'network rejected transaction');
  await pollTransaction(sent.hash);
  return sent.hash;
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
