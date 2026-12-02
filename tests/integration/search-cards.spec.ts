import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

const DIGITS_AS_LETTERS = 'ghijklmnop';
const RUN_ID = crypto
  .randomUUID()
  .slice(0, 8)
  .replace(/\d/g, (digit) => DIGITS_AS_LETTERS.charAt(Number(digit)));
const created = {
  cards: [] as string[],
  albums: [] as string[],
  categories: [] as string[],
  rarities: [] as string[],
  languages: [] as string[],
};
const ids = { futebol: '', copa: '', lendaria: '', comum: '', espanhol: '' };

interface CardsBody {
  data: { name: string; number: string | null; rarity: { name: string } | null }[];
  meta: { total: number; pageSize: number };
}

const searchCards = (query: Record<string, string>) =>
  request(createApp()).get('/api/v1/search/cards').query(query);

const namesOf = async (query: Record<string, string>) =>
  ((await searchCards(query)).body as CardsBody).data.map(({ name }) => name);

async function createCard(name: string, data: Partial<Prisma.CardUncheckedCreateInput> = {}) {
  const card = await prisma.card.create({
    data: { name: `${name} ${RUN_ID}`, albumId: ids.copa, ...data },
  });
  created.cards.push(card.id);
}

async function createReferences() {
  const lendaria = await prisma.rarity.create({
    data: { name: `Lendária ${RUN_ID}`, sortOrder: 1 },
  });
  const comum = await prisma.rarity.create({ data: { name: `Comum ${RUN_ID}`, sortOrder: 2 } });
  const espanhol = await prisma.language.create({
    data: { name: `Espanhol ${RUN_ID}`, code: RUN_ID.slice(0, 5) },
  });
  const alemao = await prisma.language.create({
    data: { name: `Alemão ${RUN_ID}`, code: RUN_ID.slice(3, 8) },
  });
  Object.assign(ids, { lendaria: lendaria.id, comum: comum.id, espanhol: espanhol.id });
  created.rarities.push(lendaria.id, comum.id);
  created.languages.push(espanhol.id, alemao.id);
}

async function createCatalog() {
  const futebol = await prisma.category.create({
    data: { name: `Futebol ${RUN_ID}`, slug: `fut-${RUN_ID}` },
  });
  const selecoes = await prisma.category.create({
    data: { name: `Seleções ${RUN_ID}`, slug: `sel-${RUN_ID}`, parentCategoryId: futebol.id },
  });
  created.categories.push(selecoes.id, futebol.id);
  ids.futebol = futebol.id;
  const copa = await prisma.album.create({
    data: { title: `Copa do Mundo 2026 ${RUN_ID}`, categoryId: selecoes.id },
  });
  const inactive = await prisma.album.create({
    data: { title: `Inativo ${RUN_ID}`, status: 'INACTIVE' },
  });
  created.albums.push(copa.id, inactive.id);
  ids.copa = copa.id;
  await createCard('Lionel Messi', {
    number: '10',
    rarityId: ids.lendaria,
    categoryId: selecoes.id,
  });
  await createCard('Lionel Scaloni', {
    number: '11',
    rarityId: ids.comum,
    languageId: ids.espanhol,
  });
  await createCard('Lionel Rascunho', { number: '12', status: 'DRAFT' });
  await createCard('Lionel Excluído', { number: '13', deletedAt: new Date() });
  await createCard('Lionel Inativo', { albumId: inactive.id });
  const pokemon = await prisma.category.create({
    data: { name: `Pokémon ${RUN_ID}`, slug: `pkm-${RUN_ID}` },
  });
  created.categories.push(pokemon.id);
  await createCard('Pikachu', { albumId: null, categoryId: pokemon.id });
}

beforeAll(async () => {
  await createReferences();
  await createCatalog();
});

afterAll(async () => {
  await prisma.card.deleteMany({ where: { id: { in: created.cards } } });
  await prisma.album.deleteMany({ where: { id: { in: created.albums } } });
  await prisma.category.deleteMany({ where: { id: { in: created.categories } } });
  await prisma.rarity.deleteMany({ where: { id: { in: created.rarities } } });
  await prisma.language.deleteMany({ where: { id: { in: created.languages } } });
});

describe('GET /api/v1/search/cards', () => {
  it('CA1 e CA10: sem token, "lionel" traz as duas cartas publicadas, sem rascunho, excluída ou álbum inativo', async () => {
    const res = await searchCards({ q: `LIONEL`, albumId: ids.copa });

    const body = res.body as CardsBody;
    expect(res.status).toBe(200);
    expect(body.data.map(({ name }) => name)).toEqual([
      `Lionel Messi ${RUN_ID}`,
      `Lionel Scaloni ${RUN_ID}`,
    ]);
    expect(body.meta.pageSize).toBe(8);
    expect(await namesOf({ q: RUN_ID })).toEqual([
      `Lionel Messi ${RUN_ID}`,
      `Lionel Scaloni ${RUN_ID}`,
      `Pikachu ${RUN_ID}`,
    ]);
  });

  it('CA2: acha a carta pelo número no mesmo campo', async () => {
    expect(await namesOf({ q: '10', albumId: ids.copa })).toEqual([`Lionel Messi ${RUN_ID}`]);
  });

  it('CA3: a coleção escolhida mostra só as cartas do álbum', async () => {
    expect(await namesOf({ albumId: ids.copa })).toEqual([
      `Lionel Messi ${RUN_ID}`,
      `Lionel Scaloni ${RUN_ID}`,
    ]);
  });

  it('CA4: a categoria raiz traz as cartas das subcategorias e do álbum dela', async () => {
    expect(await namesOf({ categoryId: ids.futebol })).toEqual([
      `Lionel Messi ${RUN_ID}`,
      `Lionel Scaloni ${RUN_ID}`,
    ]);
  });

  it('CA5 e CA6: raridade e idioma filtram e se combinam com o termo', async () => {
    expect(await namesOf({ q: RUN_ID, rarityId: ids.lendaria })).toEqual([
      `Lionel Messi ${RUN_ID}`,
    ]);
    expect(await namesOf({ q: RUN_ID, languageId: ids.espanhol })).toEqual([
      `Lionel Scaloni ${RUN_ID}`,
    ]);
  });

  it('CA8: sem correspondência devolve a lista vazia', async () => {
    expect(await namesOf({ q: `nada ${RUN_ID}` })).toEqual([]);
  });

  it('R13: recusa termo de 1 caractere e filtro que não é uuid com 400', async () => {
    expect((await searchCards({ q: 'l' })).status).toBe(400);
    expect((await searchCards({ rarityId: 'lendaria' })).status).toBe(400);
  });
});

describe('GET /api/v1/rarities e /languages', () => {
  it('L11: raridade na ordem do cadastro e idioma em ordem alfabética, sem token', async () => {
    const rarities = (await request(createApp()).get('/api/v1/rarities')).body as {
      data: { name: string }[];
    };
    const languages = (await request(createApp()).get('/api/v1/languages')).body as {
      data: { name: string }[];
    };

    const ours = (items: { name: string }[]) =>
      items.map(({ name }) => name).filter((name) => name.includes(RUN_ID));
    expect(ours(rarities.data)).toEqual([`Lendária ${RUN_ID}`, `Comum ${RUN_ID}`]);
    expect(ours(languages.data)).toEqual([`Alemão ${RUN_ID}`, `Espanhol ${RUN_ID}`]);
  });
});
