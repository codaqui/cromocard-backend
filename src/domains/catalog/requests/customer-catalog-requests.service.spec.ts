import { beforeEach, describe, expect, it } from 'vitest';

import type { CategoryRoot } from '@/domains/catalog/category-roots.service';
import type { Prisma } from '@/generated/prisma/client';
import { ValidationError } from '@/shared/errors/http-errors';

import type { ReferenceIds } from './catalog-requests.repository';
import { InvalidReferenceError } from './customer-catalog-requests.errors';
import type {
  CustomerCatalogRequestsRepository,
  MyCatalogRequestRecord,
  NewCatalogRequest,
  ReferencesToCheck,
  RequestAlbumRecord,
} from './customer-catalog-requests.repository';
import { CustomerCatalogRequestsService } from './customer-catalog-requests.service';
import type { AlbumRequestData, CardRequestData } from './customer-catalog-requests.validator';

const id = (suffix: string) => `0199a000-0000-7000-8000-0000000000${suffix}`;

const FUTEBOL = { id: id('01'), name: 'Futebol' };
const COPA_DO_MUNDO = { id: id('02'), name: 'Copa do Mundo' };
const POKEMON = { id: id('03'), name: 'Pokémon' };
const LENDARIA = { id: id('04'), name: 'Lendária' };
const PORTUGUES = { id: id('05'), name: 'Português (Brasil)', code: 'pt-BR' };
const COPA_2026: RequestAlbumRecord = {
  id: id('10'),
  title: 'Copa do Mundo 2026',
  publisher: 'Panini',
  categoryId: COPA_DO_MUNDO.id,
};
const SEM_FRANQUIA: RequestAlbumRecord = {
  id: id('11'),
  title: 'Álbum sem franquia',
  publisher: null,
  categoryId: null,
};
const CUSTOMER_ID = id('90');

/** O banco guarda o JSON como texto: as chaves sem valor não voltam. */
const storedJson = (data: Prisma.InputJsonObject) =>
  JSON.parse(JSON.stringify(data)) as Prisma.JsonObject;

class InMemoryRepository implements CustomerCatalogRequestsRepository {
  albums = [COPA_2026, SEM_FRANQUIA];
  existing = new Set([
    FUTEBOL.id,
    COPA_DO_MUNDO.id,
    POKEMON.id,
    LENDARIA.id,
    PORTUGUES.id,
    PORTUGUES.code,
  ]);
  requests: (MyCatalogRequestRecord & { requesterId: string })[] = [];

  findActiveAlbums() {
    return Promise.resolve(this.albums);
  }

  findActiveAlbum(albumId: string) {
    return Promise.resolve(this.albums.find((album) => album.id === albumId) ?? null);
  }

  findPublishers() {
    return Promise.resolve(['Konami', 'Panini']);
  }

  findLanguages() {
    return Promise.resolve([PORTUGUES]);
  }

  findMissingReferences(references: ReferencesToCheck) {
    const fields = (Object.keys(references) as (keyof ReferencesToCheck)[]).filter(
      (field) => references[field],
    );
    return Promise.resolve(fields.filter((field) => !this.existing.has(references[field] ?? '')));
  }

  create({ requesterId, type, data }: NewCatalogRequest) {
    const record = {
      id: id(String(20 + this.requests.length)),
      requesterId,
      type,
      status: 'PENDING' as const,
      data: storedJson(data),
      createdAt: new Date(2026, 11, 1, 10, this.requests.length),
    };
    this.requests.push(record);
    return Promise.resolve(record);
  }

  findPageByRequester(requesterId: string, { page, pageSize }: { page: number; pageSize: number }) {
    const mine = this.requests
      .filter((request) => request.requesterId === requesterId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = mine.slice((page - 1) * pageSize, page * pageSize);
    return Promise.resolve({ items, total: mine.length });
  }
}

const names = new Map(
  [FUTEBOL, COPA_DO_MUNDO, POKEMON, LENDARIA, PORTUGUES].map(({ id: key, name }) => [key, name]),
);
names.set(COPA_2026.id, COPA_2026.title);

let repository: InMemoryRepository;
let service: CustomerCatalogRequestsService;

function card(overrides: Partial<CardRequestData> = {}): CardRequestData {
  return {
    name: 'Lionel Messi - Golden Ball',
    number: 'GB-10',
    albumId: COPA_2026.id,
    categoryId: FUTEBOL.id,
    rarityId: LENDARIA.id,
    languageId: PORTUGUES.id,
    releaseYear: 2026,
    frontImageUrl: 'https://cdn.cromocard.dev/requests/u/frente.png',
    ...overrides,
  };
}

const request = (data: CardRequestData) => service.create(CUSTOMER_ID, { type: 'CARD', data });
const storedData = () => repository.requests.at(-1)?.data as Prisma.JsonObject;

beforeEach(() => {
  repository = new InMemoryRepository();
  const roots = new Map<string, CategoryRoot>([[COPA_DO_MUNDO.id, FUTEBOL]]);
  service = new CustomerCatalogRequestsService({
    repository,
    references: {
      listRarities: () => Promise.resolve([LENDARIA]),
    },
    defaultCategories: {
      listDefaultsUncounted: () =>
        Promise.resolve([
          { ...FUTEBOL, slug: 'futebol' },
          { ...POKEMON, slug: 'pokemon' },
        ]),
    },
    categoryRoots: {
      rootsOf: (ids: string[]) =>
        Promise.resolve(new Map([...roots].filter(([key]) => ids.includes(key)))),
    },
    referenceNames: {
      findReferenceNames: ({ albumIds, categoryIds }: ReferenceIds) =>
        Promise.resolve(
          new Map([...albumIds, ...categoryIds].map((key) => [key, names.get(key) ?? '?'])),
        ),
    },
  });
});

describe('CustomerCatalogRequestsService.options', () => {
  it('CA12: traz cada álbum ativo com a franquia raiz que a carta vai herdar', async () => {
    const options = await service.options();

    expect(options.albums).toEqual([
      { id: COPA_2026.id, title: 'Copa do Mundo 2026', publisher: 'Panini', franchise: FUTEBOL },
      { id: SEM_FRANQUIA.id, title: 'Álbum sem franquia', publisher: null, franchise: null },
    ]);
  });

  it('R5: traz as franquias padrão só com id e nome, as raridades e os idiomas', async () => {
    const options = await service.options();

    expect(options.categories).toEqual([FUTEBOL, POKEMON]);
    expect(options.rarities).toEqual([LENDARIA]);
    expect(options.languages).toEqual([PORTUGUES]);
  });

  it('CCD010 R10: traz as editoras já usadas, para sugerir no formulário do álbum', async () => {
    expect((await service.options()).publishers).toEqual(['Konami', 'Panini']);
  });
});

describe('CustomerCatalogRequestsService.create', () => {
  it('CA1: grava a carta como pendente, com o cliente como solicitante, e devolve o resumo', async () => {
    const created = await request(card());

    expect(repository.requests).toHaveLength(1);
    expect(repository.requests[0]).toMatchObject({ requesterId: CUSTOMER_ID, type: 'CARD' });
    expect(created).toMatchObject({
      type: 'CARD',
      status: 'PENDING',
      name: 'Lionel Messi - Golden Ball',
      number: 'GB-10',
      imageUrl: 'https://cdn.cromocard.dev/requests/u/frente.png',
      album: 'Copa do Mundo 2026',
    });
    expect(created.code).toMatch(/^#SOL-[0-9A-F]{4}$/);
  });

  it('CA12: com álbum que tem franquia, grava a franquia do álbum, que a aprovação exige', async () => {
    const created = await request(card({ categoryId: FUTEBOL.id }));

    expect(storedData().categoryId).toBe(COPA_DO_MUNDO.id);
    expect(created.category).toBe('Copa do Mundo');
  });

  it('CA12: carta avulsa grava a franquia escolhida', async () => {
    await request(card({ albumId: null, categoryId: POKEMON.id }));

    expect(storedData()).toMatchObject({ albumId: null, categoryId: POKEMON.id });
  });

  it('CA3: carta avulsa sem franquia responde 400 com o campo pendente e nada é gravado', async () => {
    const attempt = request(card({ albumId: null, categoryId: undefined }));

    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toMatchObject({
      details: [{ field: 'data.categoryId', message: 'Informe a franquia.' }],
    });
    expect(repository.requests).toHaveLength(0);
  });

  it('R12: álbum sem franquia exige a franquia escolhida', async () => {
    await request(card({ albumId: SEM_FRANQUIA.id, categoryId: POKEMON.id }));

    expect(storedData().categoryId).toBe(POKEMON.id);
    await expect(request(card({ albumId: SEM_FRANQUIA.id, categoryId: null }))).rejects.toThrow(
      ValidationError,
    );
  });

  it('CA4: sem a foto do verso, grava sem a chave do verso', async () => {
    await request(card());

    expect(storedData()).not.toHaveProperty('backImageUrl');
    expect(storedData()).toMatchObject({
      releaseYear: 2026,
      frontImageUrl: 'https://cdn.cromocard.dev/requests/u/frente.png',
    });
  });

  it('R5: álbum inativo ou inexistente responde 422 INVALID_REFERENCE', async () => {
    const attempt = request(card({ albumId: id('99') }));

    await expect(attempt).rejects.toBeInstanceOf(InvalidReferenceError);
    await expect(attempt).rejects.toMatchObject({
      statusCode: 422,
      details: [{ field: 'data.albumId', message: 'O álbum não está disponível no catálogo.' }],
    });
    expect(repository.requests).toHaveLength(0);
  });

  it('R5: raridade e idioma inexistentes respondem 422 com cada campo', async () => {
    const attempt = request(card({ rarityId: id('97'), languageId: id('98') }));

    await expect(attempt).rejects.toMatchObject({
      code: 'INVALID_REFERENCE',
      details: [
        { field: 'data.rarityId', message: 'A raridade não está disponível no catálogo.' },
        { field: 'data.languageId', message: 'O idioma não está disponível no catálogo.' },
      ],
    });
  });

  it('R5: franquia excluída da carta avulsa responde 422', async () => {
    await expect(request(card({ albumId: null, categoryId: id('96') }))).rejects.toMatchObject({
      details: [
        { field: 'data.categoryId', message: 'A franquia não está disponível no catálogo.' },
      ],
    });
  });
});

describe('CustomerCatalogRequestsService.create (álbum, CCD010)', () => {
  const album = (overrides: Partial<AlbumRequestData> = {}): AlbumRequestData => ({
    title: 'Panini Brasileirão 2026',
    publisher: 'Panini',
    year: 2026,
    categoryId: FUTEBOL.id,
    ...overrides,
  });
  const requestAlbum = (data: AlbumRequestData) =>
    service.create(CUSTOMER_ID, { type: 'ALBUM', data });

  it('CA1: grava o álbum pendente com o cliente, com a franquia, e devolve o título', async () => {
    const created = await requestAlbum(
      album({ totalCards: 520, languageCode: 'pt-BR', coverUrl: 'https://cdn/capa.png' }),
    );

    expect(repository.requests[0]).toMatchObject({ requesterId: CUSTOMER_ID, type: 'ALBUM' });
    expect(storedData()).toEqual({
      title: 'Panini Brasileirão 2026',
      publisher: 'Panini',
      year: 2026,
      categoryId: FUTEBOL.id,
      totalCards: 520,
      languageCode: 'pt-BR',
      coverUrl: 'https://cdn/capa.png',
    });
    expect(created).toMatchObject({
      type: 'ALBUM',
      status: 'PENDING',
      name: 'Panini Brasileirão 2026',
      number: null,
      imageUrl: 'https://cdn/capa.png',
      category: 'Futebol',
    });
  });

  it('CA2: sem os opcionais, o álbum é gravado só com o que o cliente informou', async () => {
    await requestAlbum(album());

    expect(Object.keys(storedData())).toEqual(['title', 'publisher', 'year', 'categoryId']);
  });

  it('R5: franquia ou idioma que não existem respondem 422 e nada é gravado', async () => {
    const attempt = requestAlbum(album({ categoryId: id('96'), languageCode: 'xx' }));

    await expect(attempt).rejects.toMatchObject({
      code: 'INVALID_REFERENCE',
      details: [
        { field: 'data.categoryId', message: 'A franquia não está disponível no catálogo.' },
        { field: 'data.languageCode', message: 'O idioma não está disponível no catálogo.' },
      ],
    });
    expect(repository.requests).toHaveLength(0);
  });
});

describe('CustomerCatalogRequestsService.listMine', () => {
  it('R14: lista as do cliente, da mais nova à mais antiga, com o total para o contador', async () => {
    for (const name of ['Primeira', 'Segunda', 'Terceira', 'Quarta']) {
      await request(card({ name }));
    }
    await service.create(id('91'), { type: 'CARD', data: card({ name: 'De outro cliente' }) });

    const { items, meta } = await service.listMine(CUSTOMER_ID, { page: 1, pageSize: 3 });

    expect(items.map(({ name }) => name)).toEqual(['Quarta', 'Terceira', 'Segunda']);
    expect(meta).toEqual({ page: 1, pageSize: 3, total: 4, totalPages: 2 });
  });

  it('L19: a solicitação de álbum mostra o título e a capa, sem número', async () => {
    repository.requests.push({
      id: id('80'),
      requesterId: CUSTOMER_ID,
      type: 'ALBUM',
      status: 'APPROVED',
      data: { title: 'Panini Brasileirão 2026', coverUrl: 'https://cdn/capa.png' },
      createdAt: new Date(2026, 11, 1, 12),
    });

    const { items } = await service.listMine(CUSTOMER_ID, { page: 1, pageSize: 3 });

    expect(items[0]).toMatchObject({
      type: 'ALBUM',
      status: 'APPROVED',
      name: 'Panini Brasileirão 2026',
      number: null,
      imageUrl: 'https://cdn/capa.png',
      album: null,
      category: null,
    });
  });

  it('R14: a sugestão de categoria (CCD103) aparece pelo nome, sem imagem', async () => {
    repository.requests.push({
      id: id('81'),
      requesterId: CUSTOMER_ID,
      type: 'CATEGORY',
      status: 'PENDING',
      data: { name: 'Anime & Mangá' },
      createdAt: new Date(2026, 11, 1, 13),
    });

    const { items } = await service.listMine(CUSTOMER_ID, { page: 1, pageSize: 3 });

    expect(items[0]).toMatchObject({ type: 'CATEGORY', name: 'Anime & Mangá', imageUrl: null });
  });
});
