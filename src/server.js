import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StrKey } from '@stellar/stellar-sdk';
import { config } from './config.js';
import { lookup, drop } from './pendingQuestions.js';
import { issueChallenge, verifyPayment, fulfillOracleCall } from './oracle.js';
import { registerWorker, unregisterWorker, submitAnswer, onlineCount, sendTo, isOnline } from './dispatch.js';
import { buildSponsoredOnboardTx, finalizeSponsoredOnboardTx, feeBumpSubmitPayment } from './sponsor.js';

for (const k of ['contractId', 'platformSecret', 'platformAddress']) {
  if (!config[k]) { console.error(`missing config: ${k}`); process.exit(1); }
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(`[${req.method} ${req.path}]`, e.message);
  res.status(e.status ?? 500).json({ error: e.status ? e.message : 'internal error' });
});

app.get('/health', (_req, res) => res.json({ ok: true, onlineWorkers: onlineCount(), contractId: config.contractId }));

const inFlight = new Set(); // blocks a retried step 2 from double-dispatching while the first is running

app.post('/oracle', wrap(async (req, res) => {
  const qid = req.get('X-Question-Id');
  const paymentTx = req.get('X-Payment-Tx');
  if (!qid || !paymentTx) {
    const question = req.body?.question;
    if (typeof question !== 'string' || !question.trim() || question.length > 2000) {
      return res.status(400).json({ error: 'body.question must be a non-empty string (max 2000 chars)' });
    }
    return res.status(402).json(issueChallenge(question.trim()));
  }
  const question = lookup(qid);
  if (!question) return res.status(400).json({ error: 'unknown or expired questionId' });
  if (inFlight.has(qid)) return res.status(409).json({ error: 'question already being fulfilled' });
  inFlight.add(qid);
  try {
    const v = await verifyPayment(qid);
    if (!v.ok) return res.status(402).json({ error: 'payment not confirmed', reason: v.reason });
    drop(qid);
    res.json(await fulfillOracleCall(qid, question));
  } finally {
    inFlight.delete(qid);
  }
}));

app.post('/sponsor/onboard/build', wrap(async (req, res) => {
  res.json({ xdr: await buildSponsoredOnboardTx(req.body?.address) });
}));
app.post('/sponsor/onboard/submit', wrap(async (req, res) => {
  res.json({ hash: await finalizeSponsoredOnboardTx(String(req.body?.xdr ?? '')) });
}));
app.post('/sponsor/pay', wrap(async (req, res) => {
  const { xdr, payerAddress, questionId } = req.body ?? {};
  res.json({ hash: await feeBumpSubmitPayment(String(xdr ?? ''), payerAddress, questionId) });
}));

app.get('/app/events', (req, res) => {
  const worker = String(req.query.worker ?? '');
  if (!StrKey.isValidEd25519PublicKey(worker)) return res.status(400).json({ error: 'worker must be a Stellar G-address' });
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  registerWorker(worker, res);
  sendTo(res, 'connected', { worker });
  const ka = setInterval(() => res.write(': keep-alive\n\n'), 15000);
  req.on('close', () => { clearInterval(ka); unregisterWorker(worker, res); });
});

app.post('/app/answer', (req, res) => {
  const { questionId, workerId, answer } = req.body ?? {};
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 1000) return res.status(400).json({ error: 'answer must be a non-empty string (max 1000 chars)' });
  // shortcut: workerId is unauthenticated (any client can claim any online address); add signed challenges before mainnet
  if (!isOnline(String(workerId))) return res.status(409).json({ error: 'worker is not online' });
  if (!submitAnswer(questionId, String(workerId), answer.trim())) return res.status(409).json({ error: 'question closed, expired, or already answered by this worker' });
  res.json({ ok: true });
});

// APP_DIST: built worker app to serve; defaults to the monorepo layout. Missing dir = API only.
const dist = process.env.APP_DIST || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../app/dist');
app.use(express.static(dist));

app.listen(config.port, () => console.log(`StellarSage backend on :${config.port} contract=${config.contractId}`));
