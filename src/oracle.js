import { config } from './config.js';
import { stash } from './pendingQuestions.js';
import { dispatchAndCollect } from './dispatch.js';
import { reconcile } from './reconcile.js';
import { invokeAsAdmin, getQuestionOnChain, u64Arg, vecOfAddresses } from './stellarClient.js';

export function issueChallenge(question) {
  const questionId = stash(question).toString();
  return {
    questionId,
    amount: config.priceDisplay,
    amountStroops: config.priceStroops.toString(),
    asset: { code: config.usdcCode, issuer: config.usdcIssuer, sacId: config.usdcSacId },
    contractId: config.contractId,
    network: config.networkPassphrase,
    instructions:
      `Invoke submit(payer, ${questionId}, ${config.priceStroops}) on contract ${config.contractId}, ` +
      `then retry POST /oracle with headers X-Payment-Tx: <tx hash> and X-Question-Id: ${questionId}. ` +
      'No XLM? Sign the submit() tx and POST it to /sponsor/pay to have the fee sponsored.',
  };
}

export async function verifyPayment(questionId) {
  const q = await getQuestionOnChain(questionId);
  if (!q) return { ok: false, reason: 'payment not found on-chain' };
  if (q.status !== 'Pending') return { ok: false, reason: `question is ${q.status}, not Pending` };
  if (q.amount < config.priceStroops) return { ok: false, reason: `paid ${q.amount}, need ${config.priceStroops}` };
  return { ok: true, payer: q.payer };
}

async function refund(questionId) {
  // One retry: the refund is the fail-closed path, so give it a second chance on a transient RPC error.
  try { return await invokeAsAdmin('refund', [u64Arg(questionId)]); }
  catch (e) { console.error(`[oracle] refund ${questionId} failed once: ${e.message}`); }
  return invokeAsAdmin('refund', [u64Arg(questionId)]);
}

// Always ends in exactly one settlement attempt: resolve on confident consensus, refund otherwise.
export async function fulfillOracleCall(questionId, questionText) {
  let submissions = [];
  let r = { consensus: null, confidence: 0, matchingWorkerIds: [], method: 'error' };
  let reason = null;
  try {
    submissions = await dispatchAndCollect(questionId, questionText, {
      quorumSize: config.quorumSize, timeoutMs: config.quorumTimeoutMs,
    });
    r = await reconcile(questionText, submissions);
  } catch (e) {
    reason = `internal error: ${e.message}`;
  }
  const base = { questionId: String(questionId), question: questionText, confidence: r.confidence, reconciliationMethod: r.method, totalAnswers: submissions.length };

  if (!reason && submissions.length > 0 && r.matchingWorkerIds.length > 0 && r.confidence >= config.minConfidence) {
    try {
      const payoutTx = await invokeAsAdmin('resolve', [u64Arg(questionId), vecOfAddresses(r.matchingWorkerIds)]);
      console.log(`[oracle] resolved ${questionId} tx=${payoutTx} workers=${r.matchingWorkerIds.length}`);
      return { ...base, outcome: 'resolved', answer: r.consensus, matchingWorkers: r.matchingWorkerIds, payoutTx };
    } catch (e) {
      reason = `payout failed, refunding: ${e.message}`;
    }
  }
  reason ??= submissions.length === 0 ? 'no worker answered in time'
    : r.matchingWorkerIds.length === 0 ? 'no matching answers'
    : `confidence ${r.confidence.toFixed(2)} below ${config.minConfidence}`;
  const refundTx = await refund(questionId); // throws only if both attempts fail; caller reports 500
  console.log(`[oracle] refunded ${questionId} tx=${refundTx} reason="${reason}"`);
  return { ...base, outcome: 'refunded', reason, refundTx };
}
