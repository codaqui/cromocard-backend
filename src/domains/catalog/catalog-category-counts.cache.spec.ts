import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '@/lib/transaction';

import {
  CachedCategoryCardCounts,
  CARD_COUNTS_TTL_AFTER_WRITE_MS,
  CARD_COUNTS_TTL_MS,
} from './catalog-category-counts.cache';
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

  it('continua devolvendo a contagem guardada logo depois de uma escrita', async () => {
    await cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 119);

    cache.invalidate();
    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS - 1;
    const counts = await cache.countByCategory(['pokemon']);

    expect(counts.get('pokemon')).toBe(120);
    expect(source.calls).toHaveLength(1);
  });

  it('consulta de novo quando passam 5 s da escrita', async () => {
    await cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 119);

    cache.invalidate();
    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS;
    const counts = await cache.countByCategory(['pokemon']);

    expect(counts.get('pokemon')).toBe(119);
    expect(source.calls).toHaveLength(2);
  });

  it('não adia a validade quando as escritas se repetem', async () => {
    await cache.countByCategory(['pokemon']);
    cache.invalidate();
    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS - 1;
    cache.invalidate();

    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS;
    await cache.countByCategory(['pokemon']);

    expect(source.calls).toHaveLength(2);
  });

  it('guarda por só 5 s a contagem de uma leitura feita durante uma escrita', async () => {
    source.holdNextCall = true;
    const readDuringWrite = cache.countByCategory(['pokemon']);
    cache.invalidate();
    source.release();
    await readDuringWrite;

    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS - 1;
    await cache.countByCategory(['pokemon']);
    clock = CARD_COUNTS_TTL_AFTER_WRITE_MS;
    await cache.countByCategory(['pokemon']);

    expect(source.calls).toHaveLength(2);
  });

  it('faz uma consulta só para leituras simultâneas das mesmas categorias', async () => {
    source.holdNextCall = true;
    const first = cache.countByCategory(['pokemon', 'futebol']);
    const second = cache.countByCategory(['futebol', 'pokemon']);
    source.release();

    const counts = await Promise.all([first, second]);

    expect(counts.map(asObject)).toEqual([
      { pokemon: 120, futebol: 7300 },
      { pokemon: 120, futebol: 7300 },
    ]);
    expect(source.calls).toHaveLength(1);
  });

  it('consulta de novo na hora depois de descartar tudo', async () => {
    await cache.countByCategory(['pokemon']);
    source.totals.set('pokemon', 119);

    cache.clear();
    const counts = await cache.countByCategory(['pokemon']);

    expect(counts.get('pokemon')).toBe(119);
    expect(source.calls).toHaveLength(2);
  });

  it('usa o relógio do sistema quando nenhum é informado', async () => {
    const withSystemClock = new CachedCategoryCardCounts(source);

    await withSystemClock.countByCategory(['pokemon']);
    await withSystemClock.countByCategory(['pokemon']);

    expect(source.calls).toHaveLength(1);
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
