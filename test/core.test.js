import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactMatchVote, reconcile } from '../src/reconcile.js';
import { dispatchAndCollect, submitAnswer } from '../src/dispatch.js';

test('vote: paraphrase-free majority with normalization', () => {
  const r = exactMatchVote([{ workerId: 'a', answer: 'Paris' }, { workerId: 'b', answer: ' paris. ' }, { workerId: 'c', answer: 'Lyon' }]);
  assert.deepEqual(r.matchingWorkerIds, ['a', 'b']);
  assert.ok(Math.abs(r.confidence - 2 / 3) < 1e-9);
});

test('vote: a tie stays below 0.6', () => {
  const r = exactMatchVote([{ workerId: 'a', answer: 'x' }, { workerId: 'b', answer: 'y' }]);
  assert.equal(r.confidence, 0.5);
});

test('reconcile: no submissions → zero confidence', async () => {
  assert.equal((await reconcile('q', [])).confidence, 0);
});

test('collector: quorum finishes early, rejects duplicates and late answers', async () => {
  const p = dispatchAndCollect('1', 'q', { quorumSize: 2, timeoutMs: 10_000 });
  assert.equal(submitAnswer('1', 'a', 'x'), true);
  assert.equal(submitAnswer('1', 'a', 'x'), false);
  assert.equal(submitAnswer('1', 'b', 'x'), true);
  assert.equal((await p).length, 2);
  assert.equal(submitAnswer('1', 'c', 'x'), false);
});

test('collector: timeout resolves with partial answers', async () => {
  const p = dispatchAndCollect('2', 'q', { quorumSize: 3, timeoutMs: 50 });
  submitAnswer('2', 'a', 'x');
  assert.equal((await p).length, 1);
});
