import { describe, expect, it } from 'vitest';

import type { CardListingsReader } from '@/domains/marketplace/listings/listings.contract';

import type { CardSearchCriteria, CardSearchRecord, CardsRepository } from './cards.repository';
import { CARD_SEARCH_LIMIT, type CardCollectionReader, CardsService } from './cards.service';
import type { CardInCollection } from './cards.view';

const COPA_2026 = { id: '0199a000-0000-7000-8000-000000002026', title: 'Copa do Mundo 2026' };
const COPA_2022 = { id: '0199a000-0000-7000-8000-000000002022', title: 'Copa do Mundo 2022' };

function card(name: string, overrides: Partial<CardSearchRecord> = {}): CardSearchRecord {
  return {
    id: `id-${name}`,
    name,
    number: null,
    variants: null,
    frontImageUrl: `https://cdn/${name}.png`,
    album: COPA_2026,
    ...overrides,
  };
}

const matches = (record: CardSearchRecord, q: string) =>
  [record.name, record.number ?? ''].some((field) => field.toLowerCase().includes(q.toLowerCase()));

function inMemoryRepository(catalog: CardSearchRecord[]): CardsRepository {
  return {
    findPublicById: () => Promise.resolve(null),
    existsPublic: () => Promise.resolve(false),
    averageSalePriceSince: () => Promise.resolve(null),
    searchActive: ({ q, albumId, limit }: CardSearchCriteria) => {
      const found = catalog
        .filter((record) => matches(record, q))
        .sort((a, b) => a.name.localeCompare(b.name));
      const fromAlbum = found.filter((record) => record.album?.id === albumId);
      const others = found.filter((record) => record.album?.id !== albumId);
      return Promise.resolve([...fromAlbum, ...others].slice(0, limit));
    },
  };
}

const ANA = 'ana';
const noListings = {} as CardListingsReader;

/** A coleção da Ana em memória: quem pergunta por outro cliente não vê as cartas dela. */
function collectionOf(held: Record<string, CardInCollection>): CardCollectionReader {
  return {
    heldCards: (userId, cardIds) =>
      Promise.resolve(
        new Map(
          cardIds
            .filter((id) => userId === ANA && id in held)
            .map((id) => [id, held[id]!] as const),
        ),
      ),
  };
}

interface SearchOptions {
  albumId?: string;
  held?: Record<string, CardInCollection>;
}

const search = (
  catalog: CardSearchRecord[],
  q: string,
  { albumId, held = {} }: SearchOptions = {},
) =>
  new CardsService(inMemoryRepository(catalog), {
    listings: noListings,
    collection: collectionOf(held),
  }).search(ANA, { q, albumId });

describe('CardsService.search', () => {
  it('CA1: acha pelo nome sem diferenciar maiúsculas e monta a linha do resultado', async () => {
    const catalog = [
      card('Kylian Mbappé', { number: '09', variants: 'Refractor, Prata' }),
      card('Kylian Mbappé Jr', { number: '21', album: COPA_2022, variants: 'Paralela' }),
      card('Lionel Messi', { number: '10' }),
    ];

    const results = await search(catalog, 'MBAPPÉ');

    expect(results).toEqual([
      {
        id: 'id-Kylian Mbappé',
        name: 'Kylian Mbappé',
        number: '09',
        variant: 'Refractor',
        frontImageUrl: 'https://cdn/Kylian Mbappé.png',
        album: COPA_2026,
        inCollection: null,
      },
      expect.objectContaining({ name: 'Kylian Mbappé Jr', variant: 'Paralela', album: COPA_2022 }),
    ]);
  });

  it('CA2: acha a carta pelo número', async () => {
    const results = await search([card('Lionel Messi', { number: '10' }), card('Neymar')], '10');

    expect(results.map(({ name }) => name)).toEqual(['Lionel Messi']);
  });

  it('CA4: sem correspondência devolve a lista vazia', async () => {
    expect(await search([card('Lionel Messi')], 'pelé')).toEqual([]);
  });

  it('CA9: a carta avulsa vem sem álbum, e sem variante quando não tem', async () => {
    const [loose] = await search([card('Carta Avulsa', { album: null, variants: '' })], 'avulsa');

    expect(loose).toMatchObject({ album: null, variant: null, number: null });
  });

  it('CA10: põe o álbum aberto primeiro e para no limite de 20', async () => {
    const others = Array.from({ length: 25 }, (_, index) =>
      card(`A Messi ${String(index).padStart(2, '0')}`, { album: COPA_2022 }),
    );
    const opened = card('Z Messi da Copa aberta');

    const results = await search([...others, opened], 'messi', { albumId: COPA_2026.id });

    expect(results).toHaveLength(CARD_SEARCH_LIMIT);
    expect(results[0]?.name).toBe('Z Messi da Copa aberta');
    expect(results[1]?.name).toBe('A Messi 00');
  });

  it('CCD022 CA3: a carta que o cliente já tem vem com o status e a quantidade; as outras, com null', async () => {
    const catalog = [card('Kylian Mbappé'), card('Kylian Mbappé Jr', { album: COPA_2022 })];
    const held = { 'id-Kylian Mbappé Jr': { status: 'DUPLICATE', quantity: 3 } } as const;

    const results = await search(catalog, 'mbappé', { held });

    expect(results.map(({ name, inCollection }) => [name, inCollection])).toEqual([
      ['Kylian Mbappé', null],
      ['Kylian Mbappé Jr', { status: 'DUPLICATE', quantity: 3 }],
    ]);
  });
});
