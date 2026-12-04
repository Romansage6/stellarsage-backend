import { Keypair, Contract, TransactionBuilder, BASE_FEE, rpc, nativeToScVal, scValToNative, Address, xdr } from '@stellar/stellar-sdk';
import { config } from './config.js';

export const server = new rpc.Server(config.rpcUrl);
const platform = () => Keypair.fromSecret(config.platformSecret);

export const u64Arg = (v) => nativeToScVal(BigInt(v), { type: 'u64' });
export const vecOfAddresses = (addrs) => xdr.ScVal.scvVec(addrs.map((a) => new Address(a).toScVal()));

export async function pollTransaction(hash, { timeoutMs = 60000, intervalMs = 1500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await server.getTransaction(hash);
    if (r.status === 'SUCCESS') return r;
    if (r.status === 'FAILED') throw new Error(`tx ${hash} failed`);
    await new Promise((res) => setTimeout(res, intervalMs));
  }
  throw new Error(`tx ${hash} not confirmed within ${timeoutMs}ms`);
}

export async function sendAndPoll(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error(`send failed: ${sent.errorResult?.toXDR('base64') ?? 'unknown'}`);
  await pollTransaction(sent.hash);
  return sent.hash;
}

// Used ONLY for resolve/refund.
export async function invokeAsAdmin(method, args) {
  const kp = platform();
  const account = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(new Contract(config.contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  return sendAndPoll(prepared);
}

// Zero-fee simulation of get_question; no signature needed. Returns null if not found.
export async function getQuestionOnChain(questionId) {
  const source = await server.getAccount(config.platformAddress);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(new Contract(config.contractId).call('get_question', u64Arg(questionId)))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) return null; // QuestionNotFound or other contract error
  const q = scValToNative(sim.result.retval);
  return { payer: q.payer, amount: BigInt(q.amount), status: Array.isArray(q.status) ? q.status[0] : q.status, createdAt: q.created_at };
}
