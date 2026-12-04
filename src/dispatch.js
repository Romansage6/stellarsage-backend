const workers = new Map();    // workerId -> SSE response
const collectors = new Map(); // questionId -> { submissions, quorumSize, finish }

export const onlineCount = () => workers.size;

export function registerWorker(workerId, res) {
  workers.get(workerId)?.end(); // one connection per address
  workers.set(workerId, res);
}

export function unregisterWorker(workerId, res) {
  if (workers.get(workerId) === res) workers.delete(workerId);
}

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export function broadcast(event, data) {
  for (const res of workers.values()) sse(res, event, data);
}

export const sendTo = sse;

// Always resolves (never rejects) with whatever submissions arrived.
export function dispatchAndCollect(questionId, questionText, { quorumSize, timeoutMs }) {
  const id = String(questionId);
  return new Promise((resolve) => {
    const c = { submissions: [], quorumSize, finish: null };
    const timer = setTimeout(() => c.finish(), timeoutMs);
    c.finish = () => {
      clearTimeout(timer);
      collectors.delete(id);
      resolve(c.submissions);
    };
    collectors.set(id, c);
    broadcast('question', { questionId: id, question: questionText, quorumSize, expiresInMs: timeoutMs });
  });
}

export function submitAnswer(questionId, workerId, answer) {
  const c = collectors.get(String(questionId));
  if (!c) return false;                                         // closed / expired / unknown
  if (c.submissions.some((s) => s.workerId === workerId)) return false; // duplicate
  c.submissions.push({ workerId, answer });
  if (c.submissions.length >= c.quorumSize) c.finish();
  return true;
}

export const isOnline = (workerId) => workers.has(workerId);
