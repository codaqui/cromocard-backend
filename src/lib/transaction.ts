import { logger } from '@/config/logger';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

export type Transaction = Prisma.TransactionClient;

export type TransactionRunner = <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>;

type CommitCallback = () => void;

const pendingCallbacks = new WeakMap<Transaction, CommitCallback[]>();

/** Os dados já foram gravados: a falha de um efeito colateral vai para o log e não impede os outros. */
function runSafely(callback: CommitCallback): void {
  try {
    callback();
  } catch (error) {
    logger.error({ err: error }, 'Falha num efeito colateral depois do commit');
  }
}

export const runInTransaction: TransactionRunner = async (work) => {
  const callbacks: CommitCallback[] = [];
  const result = await prisma.$transaction((tx) => {
    pendingCallbacks.set(tx, callbacks);
    return work(tx);
  });
  callbacks.forEach(runSafely);
  return result;
};

export function afterCommit(tx: Transaction | undefined, callback: CommitCallback): void {
  const pending = tx && pendingCallbacks.get(tx);
  if (pending) {
    pending.push(callback);
    return;
  }
  runSafely(callback);
}
