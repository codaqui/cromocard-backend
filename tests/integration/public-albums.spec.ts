import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';

const RUN_ID = crypto.randomUUID().slice(0, 8);
const created = { albums: [] as string[], cards: [] as string[], categories: [] as string[] };
const ids = { album: '', inactive: '' };

interface CardsBody {
  data: { number: string | null; name: string }[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

const get = (path: string, query: Record<string, string> = {}) =>
  request(createApp()).get(`/api/v1/albums${path}`).query(query);

async function createCards(albumId: string, total: number) {
  const cards = Array.from({ length: total }, (_, index) => ({
    albumId,
    number: String(index + 1).padStart(3, '0'),
    name: index === 0 ? `Charizard ${RUN_ID}` : `Carta ${index + 1} ${RUN_ID}`,
  }));
  await prisma.card.createMany({ data: cards });
  const found = await prisma.card.findMany({ where: { albumId }, select: { id: true } });
  created.cards.push(...found.map(({ id }) => id));
}

beforeAll(async () => {
  const root = await prisma.category.create({
    data: { name: `Pokémon ${RUN_ID}`, slug: `pkm-${RUN_ID}` },
  });
  const child = await prisma.category.create({
    data: { name: `TCG ${RUN_ID}`, slug: `tcg-${RUN_ID}`, parentCategoryId: root.id },
  });
  created.categories.push(child.id, root.id);
  const album = await prisma.album.create({
    data: {
      title: `Destinos Brilhantes ${RUN_ID}`,
      categoryId: child.id,
      description: 'Coleção Pokémon TCG lançada em 2026.',
      coverUrl: 'https://cdn/capa.png',
      year: 2026,
    },
  });
  const inactive = await prisma.album.create({
    data: { title: `Inativo ${RUN_ID}`, status: 'INACTIVE' },
  });
  ids.album = album.id;
  ids.inactive = inactive.id;
  created.albums.push(album.id, inactive.id);
  await createCards(album.id, 10);
  const draft = await prisma.card.create({
    data: { albumId: album.id, number: '099', name: `Rascunho ${RUN_ID}`, status: 'DRAFT' },
  });
  created.cards.push(draft.id);
});

afterAll(async () => {
  await prisma.card.deleteMany({ where: { id: { in: created.cards } } });
  await prisma.album.deleteMany({ where: { id: { in: created.albums } } });
  await prisma.category.deleteMany({ where: { id: { in: created.categories } } });
});

describe('GET /api/v1/albums/:id', () => {
  it('CA5: sem token, abre o álbum com a categoria raiz e as cartas publicadas', async () => {
    const res = await get(`/${ids.album}`);

    expect(res.status).toBe(200);
    expect((res.body as { data: unknown }).data).toEqual({
      id: ids.album,
      title: `Destinos Brilhantes ${RUN_ID}`,
      description: 'Coleção Pokémon TCG lançada em 2026.',
      coverUrl: 'https://cdn/capa.png',
      year: 2026,
      totalCards: 10,
      category: expect.objectContaining({ name: `Pokémon ${RUN_ID}` }) as unknown,
    });
  });

  it('R12: álbum inativo responde 404 ALBUM_NOT_FOUND e id inválido responde 400', async () => {
    const inactive = await get(`/${ids.inactive}`);
    const invalid = await get('/destinos');

    expect(inactive.status).toBe(404);
    expect((inactive.body as { error: string }).error).toBe('ALBUM_NOT_FOUND');
    expect(invalid.status).toBe(400);
  });
});

describe('GET /api/v1/albums/:id/cards', () => {
  it('L9: mostra 8 cartas por vez, por número, sem o rascunho', async () => {
    const res = await get(`/${ids.album}/cards`);

    const body = res.body as CardsBody;
    expect(body.data.map(({ number }) => number)).toEqual([
      '001',
      '002',
      '003',
      '004',
      '005',
      '006',
      '007',
      '008',
    ]);
    expect(body.meta).toEqual({ page: 1, pageSize: 8, total: 10, totalPages: 2 });
  });

  it('L9: busca a carta no álbum pelo nome ou pelo número', async () => {
    const byName = (await get(`/${ids.album}/cards`, { q: 'chari' })).body as CardsBody;
    const byNumber = (await get(`/${ids.album}/cards`, { q: '010' })).body as CardsBody;

    expect(byName.data.map(({ name }) => name)).toEqual([`Charizard ${RUN_ID}`]);
    expect(byNumber.data.map(({ number }) => number)).toEqual(['010']);
  });

  it('L9: % e _ no termo valem como texto, não como curinga', async () => {
    const wildcard = (await get(`/${ids.album}/cards`, { q: '%%' })).body as CardsBody;
    const single = (await get(`/${ids.album}/cards`, { q: '01_' })).body as CardsBody;

    expect([wildcard.meta.total, single.meta.total]).toEqual([0, 0]);
  });

  it('R12: as cartas de um álbum inativo respondem 404', async () => {
    expect((await get(`/${ids.inactive}/cards`)).status).toBe(404);
  });
});

describe('GET /api/v1/albums', () => {
  it('R5 da CCD024: lista só os álbuns ativos para o filtro Coleção', async () => {
    const res = await get('', { pageSize: '100' });

    const titles = (res.body as { data: { title: string }[] }).data.map(({ title }) => title);
    expect(titles).toContain(`Destinos Brilhantes ${RUN_ID}`);
    expect(titles).not.toContain(`Inativo ${RUN_ID}`);
  });
});
