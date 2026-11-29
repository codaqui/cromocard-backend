import { logger } from '@/config/logger';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

export type Transaction = Prisma.TransactionClient;

export interface TransactionOptions {
  /** Tempo máximo da transação em ms (o padrão do Prisma é 5 s). */
  timeout?: number;
}

export type TransactionRunner = <T>(
  work: (tx: Transaction) => Promise<T>,
  options?: TransactionOptions,
) => Promise<T>;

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

export const runInTransaction: TransactionRunner = async (work, options) => {
  const callbacks: CommitCallback[] = [];
  const result = await prisma.$transaction((tx) => {
    pendingCallbacks.set(tx, callbacks);
    return work(tx);
  }, options);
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
