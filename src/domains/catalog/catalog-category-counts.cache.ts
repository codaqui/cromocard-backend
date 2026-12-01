import type { Transaction } from '@/lib/transaction';

import type { CategoryCardCounts } from './catalog-category-counts.repository';
import type { CardCountsCache } from './catalog.ports';

export const CARD_COUNTS_TTL_MS = 60_000;
export const CARD_COUNTS_TTL_AFTER_WRITE_MS = 5_000;

interface CachedCount {
  total: number;
  expiresAt: number;
}

export interface CachedCategoryCardCountsOptions {
  ttlMs?: number;
  ttlAfterWriteMs?: number;
  now?: () => number;
}

export class CachedCategoryCardCounts implements CategoryCardCounts, CardCountsCache {
  private readonly entries = new Map<string, CachedCount>();
  private readonly inFlight = new Map<string, Promise<Map<string, number>>>();
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private readonly ttlMs: number;
  private readonly ttlAfterWriteMs: number;
  private readonly now: () => number;

  constructor(
    private readonly source: CategoryCardCounts,
    options: CachedCategoryCardCountsOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? CARD_COUNTS_TTL_MS;
    this.ttlAfterWriteMs = options.ttlAfterWriteMs ?? CARD_COUNTS_TTL_AFTER_WRITE_MS;
    this.now = options.now ?? (() => Date.now());
  }

  async countByCategory(categoryIds: string[], tx?: Transaction): Promise<Map<string, number>> {
    const counts = this.cachedCounts(categoryIds);
    const missing = categoryIds.filter((id) => !counts.has(id));
    (await this.load(missing, tx)).forEach((total, id) => counts.set(id, total));
    return new Map(categoryIds.map((id) => [id, counts.get(id) ?? 0]));
  }

  invalidate(): void {
    this.lastWriteAt = this.now();
    const limit = this.lastWriteAt + this.ttlAfterWriteMs;
    this.entries.forEach((entry) => (entry.expiresAt = Math.min(entry.expiresAt, limit)));
  }

  clear(): void {
    this.lastWriteAt = this.now();
    this.entries.clear();
  }

  private cachedCounts(categoryIds: string[]): Map<string, number> {
    return new Map(
      categoryIds.flatMap((id) => {
        const entry = this.freshEntry(id);
        return entry ? [[id, entry.total] as const] : [];
      }),
    );
  }

  private load(categoryIds: string[], tx?: Transaction): Promise<Map<string, number>> {
    if (categoryIds.length === 0) return Promise.resolve(new Map<string, number>());
    const key = [...categoryIds].sort().join(',');
    return this.inFlight.get(key) ?? this.query(key, categoryIds, tx);
  }

  private query(
    key: string,
    categoryIds: string[],
    tx?: Transaction,
  ): Promise<Map<string, number>> {
    const startedAt = this.now();
    const pending = this.source
      .countByCategory(categoryIds, tx)
      .then((counts) => this.store(counts, startedAt))
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, pending);
    return pending;
  }

  private freshEntry(id: string): CachedCount | undefined {
    const entry = this.entries.get(id);
    return entry && entry.expiresAt > this.now() ? entry : undefined;
  }

  private store(counts: Map<string, number>, startedAt: number): Map<string, number> {
    const writtenDuringQuery = this.lastWriteAt >= startedAt;
    const ttl = writtenDuringQuery ? this.ttlAfterWriteMs : this.ttlMs;
    const expiresAt = this.now() + ttl;
    counts.forEach((total, id) => this.entries.set(id, { total, expiresAt }));
    return counts;
  }
}
