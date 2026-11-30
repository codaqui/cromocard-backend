import type { Transaction } from '@/lib/transaction';

import type { CategoryCardCounts } from './catalog-category-counts.repository';
import type { CardCountsCache } from './catalog.ports';

export const CARD_COUNTS_TTL_MS = 60_000;

interface CachedCount {
  total: number;
  expiresAt: number;
}

export interface CachedCategoryCardCountsOptions {
  ttlMs?: number;
  now?: () => number;
}

export class CachedCategoryCardCounts implements CategoryCardCounts, CardCountsCache {
  private readonly entries = new Map<string, CachedCount>();
  private generation = 0;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(
    private readonly source: CategoryCardCounts,
    { ttlMs = CARD_COUNTS_TTL_MS, now = Date.now }: CachedCategoryCardCountsOptions = {},
  ) {
    this.ttlMs = ttlMs;
    this.now = now;
  }

  async countByCategory(categoryIds: string[], tx?: Transaction): Promise<Map<string, number>> {
    const counts = this.cachedCounts(categoryIds);
    const missing = categoryIds.filter((id) => !counts.has(id));
    (await this.load(missing, tx)).forEach((total, id) => counts.set(id, total));
    return new Map(categoryIds.map((id) => [id, counts.get(id) ?? 0]));
  }

  private cachedCounts(categoryIds: string[]): Map<string, number> {
    return new Map(
      categoryIds.flatMap((id) => {
        const entry = this.freshEntry(id);
        return entry ? [[id, entry.total] as const] : [];
      }),
    );
  }

  clear(): void {
    this.generation += 1;
    this.entries.clear();
  }

  private async load(categoryIds: string[], tx?: Transaction): Promise<Map<string, number>> {
    if (categoryIds.length === 0) return new Map();
    const generation = this.generation;
    const counts = await this.source.countByCategory(categoryIds, tx);
    if (generation === this.generation) this.store(counts);
    return counts;
  }

  private freshEntry(id: string): CachedCount | undefined {
    const entry = this.entries.get(id);
    return entry && entry.expiresAt > this.now() ? entry : undefined;
  }

  private store(counts: Map<string, number>): void {
    const expiresAt = this.now() + this.ttlMs;
    counts.forEach((total, id) => this.entries.set(id, { total, expiresAt }));
  }
}
