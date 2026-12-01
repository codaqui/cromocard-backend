import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { Prisma } from '@/generated/prisma/client';
import { AlbumStatus, CardStatus } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

interface SearchBody {
  data: {
    name: string;
    number: string | null;
    variant: string | null;
    frontImageUrl: string | null;
    album: { title: string } | null;
  }[];
}

const RUN_ID = crypto.randomUUID().slice(0, 8);
const TERM = `Mbappé ${RUN_ID}`;
const created = { cards: [] as string[], albums: [] as string[], category: '' };
const tokenOf = (role: 'CUSTOMER' | 'SELLER' | 'ADMIN') =>
  signAccessToken({ id: crypto.randomUUID(), role });

const search = (
  query: Record<string, string>,
  role: 'CUSTOMER' | 'SELLER' | 'ADMIN' = 'CUSTOMER',
) =>
  request(createApp())
    .get('/api/v1/cards/search')
    .query(query)
    .set('Authorization', `Bearer ${tokenOf(role)}`);

const names = (res: request.Response) => (res.body as SearchBody).data.map(({ name }) => name);

async function createAlbum(title: string, status: AlbumStatus = AlbumStatus.ACTIVE) {
  const album = await prisma.album.create({
    data: { title: `${title} ${RUN_ID}`, categoryId: created.category, status },
  });
  created.albums.push(album.id);
  return album.id;
}

type CardData = Omit<Prisma.CardUncheckedCreateInput, 'categoryId'>;

async function createCard(data: CardData) {
  const card = await prisma.card.create({ data: { categoryId: created.category, ...data } });
  created.cards.push(card.id);
}

const albums = { copa2026: '', copa2022: '' };
const BATCH = `Lote ${RUN_ID}`;

async function createBatch(albumId: string, prefix: string, total: number) {
  const cards = await prisma.card.createManyAndReturn({
    data: Array.from({ length: total }, (_, index) => ({
      name: `${prefix} ${BATCH} ${String(index).padStart(2, '0')}`,
      albumId,
      categoryId: created.category,
    })),
    select: { id: true },
  });
  created.cards.push(...cards.map(({ id }) => id));
}

beforeAll(async () => {
  const category = await prisma.category.create({
    data: { name: `Futebol ${RUN_ID}`, slug: `futebol-${RUN_ID}` },
  });
  created.category = category.id;
  albums.copa2026 = await createAlbum('Copa do Mundo 2026');
  albums.copa2022 = await createAlbum('Copa do Mundo 2022');
  const inactive = await createAlbum('Álbum inativo', AlbumStatus.INACTIVE);
  await createCard({
    name: `A ${TERM}`,
    number: '21',
    albumId: albums.copa2022,
    variants: 'Paralela',
  });
  await createCard({
    name: `B ${TERM}`,
    number: `N${RUN_ID}`,
    albumId: albums.copa2026,
    variants: 'Refractor, Prata',
  });
  await createCard({ name: `C ${TERM} avulsa` });
  await createCard({
    name: `D ${TERM} rascunho`,
    albumId: albums.copa2026,
    status: CardStatus.DRAFT,
  });
  await createCard({ name: `E ${TERM} excluída`, albumId: albums.copa2026, deletedAt: new Date() });
  await createCard({ name: `F ${TERM} inativo`, albumId: inactive });
  await createBatch(albums.copa2022, 'A', 22);
  await createBatch(albums.copa2026, 'Z', 2);
});

afterAll(async () => {
  await prisma.card.deleteMany({ where: { id: { in: created.cards } } });
  await prisma.album.deleteMany({ where: { id: { in: created.albums } } });
  await prisma.category.deleteMany({ where: { id: created.category } });
});

describe('GET /api/v1/cards/search', () => {
  it('CA1: acha pelo nome sem diferenciar maiúsculas, com a linha do resultado', async () => {
    const res = await search({ q: TERM.toUpperCase() });

    expect(res.status).toBe(200);
    expect((res.body as SearchBody).data).toContainEqual(
      expect.objectContaining({
        name: `B ${TERM}`,
        variant: 'Refractor',
        album: expect.objectContaining({ title: `Copa do Mundo 2026 ${RUN_ID}` }) as unknown,
      }),
    );
  });

  it('CA2: acha pelo número', async () => {
    const res = await search({ q: `n${RUN_ID}` });

    expect(names(res)).toEqual([`B ${TERM}`]);
  });

  it('CA3 e CA9: rascunho, excluída e álbum inativo ficam de fora; a avulsa entra', async () => {
    const res = await search({ q: TERM });

    expect(names(res)).toEqual([`A ${TERM}`, `B ${TERM}`, `C ${TERM} avulsa`]);
    expect((res.body as SearchBody).data[2]).toMatchObject({ album: null, variant: null });
  });

  it('CA10: põe as cartas do álbum aberto primeiro', async () => {
    const res = await search({ q: TERM, albumId: albums.copa2026 });

    expect(names(res)).toEqual([`B ${TERM}`, `A ${TERM}`, `C ${TERM} avulsa`]);
  });

  it('CA10: com mais de 20 cartas, para em 20 e põe as do álbum aberto primeiro', async () => {
    const res = await search({ q: BATCH, albumId: albums.copa2026 });

    const found = names(res);
    expect(found).toHaveLength(20);
    expect(found.slice(0, 3)).toEqual([`Z ${BATCH} 00`, `Z ${BATCH} 01`, `A ${BATCH} 00`]);
  });

  it('CA4: % e _ no termo valem como texto, não como curinga', async () => {
    for (const q of [`%${TERM.slice(1)}`, `_${TERM.slice(1)}`]) {
      expect(names(await search({ q }))).toEqual([]);
    }
  });

  it('CA4: sem correspondência devolve a lista vazia', async () => {
    const res = await search({ q: `inexistente ${RUN_ID}` });

    expect(res.status).toBe(200);
    expect((res.body as SearchBody).data).toEqual([]);
  });

  it('o vendedor também pesquisa', async () => {
    const res = await search({ q: TERM }, 'SELLER');

    expect(res.status).toBe(200);
  });

  it('recusa termo com 1 caractere, com mais de 60 ou albumId inválido com 400', async () => {
    const short = await search({ q: 'm' });
    const long = await search({ q: 'm'.repeat(61) });
    const badAlbum = await search({ q: TERM, albumId: 'copa' });

    expect([short.status, long.status, badAlbum.status]).toEqual([400, 400, 400]);
  });

  it('CA7: sem token responde 401 e o ADMIN recebe 403', async () => {
    const anonymous = await request(createApp()).get('/api/v1/cards/search').query({ q: TERM });
    const admin = await search({ q: TERM }, 'ADMIN');

    expect(anonymous.status).toBe(401);
    expect(admin.status).toBe(403);
  });
});
