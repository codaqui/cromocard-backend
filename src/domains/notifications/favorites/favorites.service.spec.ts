import { describe, expect, it } from 'vitest';

import type { CardPricesReader } from '@/domains/marketplace/listings/listings.contract';

import type { FavoriteCardsPageQuery, FavoritesRepository } from './favorites.repository';
import { FavoritesService } from './favorites.service';
import type { FavoriteCardRecord, FavoriteRef } from './favorites.types';
import { listFavoritesQuerySchema } from './favorites.validator';

const USER = 'ana';

interface Row {
  userId: string;
  cardId: string;
  createdAt: number;
  deletedAt: number | null;
}

class InMemoryFavorites implements FavoritesRepository {
  rows: Row[] = [];
  private clock = 0;

  constructor(private readonly cards: Record<string, { name: string; available: boolean }>) {}

  isTargetAvailable({ id }: FavoriteRef) {
    return Promise.resolve(this.cards[id]?.available ?? false);
  }

  isFavorited(userId: string, { id }: FavoriteRef) {
    return Promise.resolve(this.active(userId).some(({ cardId }) => cardId === id));
  }

  add(userId: string, { id }: FavoriteRef) {
    const exists = this.active(userId).some(({ cardId }) => cardId === id);
    if (!exists) this.rows.push({ userId, cardId: id, createdAt: ++this.clock, deletedAt: null });
    return Promise.resolve();
  }

  remove(userId: string, { id }: FavoriteRef) {
    this.active(userId)
      .filter(({ cardId }) => cardId === id)
      .forEach((row) => Object.assign(row, { deletedAt: ++this.clock }));
    return Promise.resolve();
  }

  findCardsPage(userId: string, { q, skip, take }: FavoriteCardsPageQuery) {
    const matches = this.active(userId)
      .filter(({ cardId }) =>
        this.nameOf(cardId)
          .toLowerCase()
          .includes(q?.toLowerCase() ?? ''),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    const items = matches.slice(skip, skip + take).map((row) => this.toRecord(row));
    return Promise.resolve({ items, total: matches.length });
  }

  summary(userId: string) {
    const cards = this.active(userId).length;
    return Promise.resolve({ cards, albums: 0, groups: 0, total: cards });
  }

  private nameOf(cardId: string) {
    return this.cards[cardId]?.name ?? '';
  }

  private active(userId: string) {
    return this.rows.filter((row) => row.userId === userId && row.deletedAt === null);
  }

  private toRecord({ cardId, createdAt }: Row): FavoriteCardRecord {
    const card = { id: cardId, name: this.nameOf(cardId), number: '10', frontImageUrl: null };
    return { id: `fav-${createdAt}`, favoritedAt: `t${createdAt}`, card: { ...card, album: null } };
  }
}

const prices: CardPricesReader = {
  lowestPricesByCards: (ids) =>
    Promise.resolve(new Map(ids.includes('messi') ? [['messi', '1750.00']] : [])),
};

function setup() {
  const repository = new InMemoryFavorites({
    messi: { name: 'Lionel Messi', available: true },
    neymar: { name: 'Neymar Jr', available: true },
    charizard: { name: 'Charizard', available: true },
    rascunho: { name: 'Rascunho', available: false },
  });
  return { repository, service: new FavoritesService(repository, prices) };
}

const card = (id: string): FavoriteRef => ({ target: 'cards', id });
const query = (input: Record<string, unknown> = {}) => listFavoritesQuerySchema.parse(input);

describe('FavoritesService', () => {
  it('CA1: favorita a carta e o estado passa a favoritado', async () => {
    const { service } = setup();

    expect(await service.status(USER, card('messi'))).toEqual({ favorited: false });
    expect(await service.add(USER, card('messi'))).toEqual({ favorited: true });
    expect(await service.status(USER, card('messi'))).toEqual({ favorited: true });
  });

  it('CA2: remover tira a carta dos favoritos e mantém a linha com deleted_at', async () => {
    const { service, repository } = setup();
    await service.add(USER, card('messi'));

    await service.remove(USER, card('messi'));

    expect(await service.status(USER, card('messi'))).toEqual({ favorited: false });
    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0]?.deletedAt).toEqual(expect.any(Number));
  });

  it('CA3: favoritar duas vezes deixa um só favorito ativo, e refavoritar cria outra linha', async () => {
    const { service, repository } = setup();
    await Promise.all([service.add(USER, card('messi')), service.add(USER, card('messi'))]);
    await service.remove(USER, card('messi'));

    await service.add(USER, card('messi'));

    expect(repository.rows.filter((row) => row.deletedAt === null)).toHaveLength(1);
    expect(repository.rows).toHaveLength(2);
  });

  it('CA4: carta em rascunho, excluída ou inexistente responde CARD_NOT_FOUND e nada é gravado', async () => {
    const { service, repository } = setup();

    await expect(service.add(USER, card('rascunho'))).rejects.toMatchObject({
      statusCode: 404,
      code: 'CARD_NOT_FOUND',
    });
    await expect(service.add(USER, card('nao-existe'))).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.rows).toHaveLength(0);
  });

  it('CA6: lista da mais recente para a mais antiga, com o menor preço ou nulo sem anúncio', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('neymar'));

    const { items, meta } = await service.listCards(USER, query());

    expect(items.map(({ card: { name } }) => name)).toEqual(['Neymar Jr', 'Lionel Messi']);
    expect(items.map(({ lowestListingPrice }) => lowestListingPrice)).toEqual([null, '1750.00']);
    expect(meta).toEqual({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('CA12: o resumo conta as cartas favoritadas e o total', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('charizard'));

    expect(await service.summary(USER)).toEqual({ cards: 2, albums: 0, groups: 0, total: 2 });
  });

  it('CA13: a busca filtra as cartas favoritadas pelo nome', async () => {
    const { service } = setup();
    await service.add(USER, card('messi'));
    await service.add(USER, card('neymar'));

    const { items } = await service.listCards(USER, query({ q: 'messi' }));

    expect(items.map(({ card: { name } }) => name)).toEqual(['Lionel Messi']);
  });
});
