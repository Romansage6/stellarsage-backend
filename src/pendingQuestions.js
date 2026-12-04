import { config } from './config.js';

const pending = new Map(); // shortcut: in-memory, lost on restart; move to Redis for multi-instance
let counter = BigInt(Date.now()) * 1000n;

export function stash(question) {
  const id = ++counter;
  pending.set(id.toString(), { question, expiresAt: Date.now() + config.pendingTtlMs });
  return id;
}

export function lookup(id) {
  const e = pending.get(String(id));
  if (!e) return null;
  if (Date.now() > e.expiresAt) { pending.delete(String(id)); return null; }
  return e.question;
}

export function drop(id) { pending.delete(String(id)); }
