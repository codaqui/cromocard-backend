import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '@/lib/transaction';

import { CachedCategoryCardCounts, CARD_COUNTS_TTL_MS } from './catalog-category-counts.cache';
import type { CategoryCardCounts } from './catalog-category-counts.repository';

const TRANSACTION = {} as Transaction;

class CountingSource implements CategoryCardCounts {
  totals = new Map<string, number>();
  calls: { ids: string[]; tx?: Transaction }[] = [];
  private pending: (() => void) | null = null;
  holdNextCall = false;

  async countByCategory(ids: string[], tx?: Transaction): Promise<Map<string, number>> {
    this.calls.push({ ids, tx });
    const counts = new Map(ids.map((id) => [id, this.totals.get(id) ?? 0]));
    if (this.holdNextCall) await this.waitForRelease();
    return counts;
  }

  release(): void {
    this.pending?.();
  }

  private waitForRelease(): Promise<void> {
    this.holdNextCall = false;
    return new Promise((resolve) => (this.pending = resolve));
  }
}

describe('CachedCategoryCardCounts', () => {
  let source: CountingSource;
  let clock: number;
  let cache: CachedCategoryCardCounts;

  beforeEach(() => {
    source = new CountingSource();
    source.totals.set('pokemon', 120).set('futebol', 7300);
    clock = 0;
    cache = new CachedCategoryCardCounts(source, { now: () => clock });
  });

  const asObject = (counts: Map<string, number>) => Object.fromEntries(counts);

  it('consulta a fonte na primeira leitura e devolve as contagens', async () => {
    const counts = await cache.countByCategory(['pokemon', 'futebol']);

    expect(asObject(counts)).toEqual({ pokemon: 120, futebol: 7300 });
    expect(source.calls).toHaveLength(1);
  });

  it('repete a leitura dentro da validade sem consultar a fonte', async () => {
    await cache.countByCategory(['pokemon', 'futebol']);
    clock = CARD_COUNTS_TTL_MS - 1;

    const counts = await cache.countByCategory(['futebol', 'pokemon']);

    expect(asObject(counts)).toEqual({ pokemon: 120, futebol: 7300 });
    expect(source.calls).toHaveLength(1);
  });

  it('consulta só as categorias que ainda não estão guardadas', async () => {
    await cache.countByCategory(['pokemon']);

    await cache.countByCategory(['pokemon', 'futebol']);

    expect(source.calls[1]?.ids).toEqual(['futebol']);
  });

  it('consulta de novo quando a validade de 60 s passa', async () => {
    await cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 121);
    clock = CARD_COUNTS_TTL_MS;

    const counts = await cache.countByCategory(['pokemon']);

    expect(counts.get('pokemon')).toBe(121);
    expect(source.calls).toHaveLength(2);
  });

  it('consulta de novo depois da limpeza', async () => {
    await cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 119);

    cache.clear();
    const counts = await cache.countByCategory(['pokemon']);

    expect(counts.get('pokemon')).toBe(119);
    expect(source.calls).toHaveLength(2);
  });

  it('não guarda a contagem de uma leitura que começou antes da limpeza', async () => {
    source.holdNextCall = true;
    const staleRead = cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 121);
    cache.clear();
    source.release();

    expect((await staleRead).get('pokemon')).toBe(120);
    expect((await cache.countByCategory(['pokemon'])).get('pokemon')).toBe(121);
  });

  it('repassa a transação para a fonte quando precisa consultar', async () => {
    await cache.countByCategory(['pokemon'], TRANSACTION);

    expect(source.calls[0]?.tx).toBe(TRANSACTION);
  });

  it('devolve um mapa vazio sem consultar a fonte quando não há categorias', async () => {
    const counts = await cache.countByCategory([]);

    expect(counts.size).toBe(0);
    expect(source.calls).toHaveLength(0);
  });
});
