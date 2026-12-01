import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

const RUN_ID = crypto.randomUUID().slice(0, 8);
const TERM = `zx${RUN_ID}`;

const created = {
  users: [] as string[],
  cards: [] as string[],
  albums: [] as string[],
  groups: [] as string[],
  listings: [] as string[],
  orders: [] as string[],
  category: '',
};
const ids = { seller: '', buyer: '', card: '', address: '' };

interface SearchBody {
  data: {
    listings: { card: { name: string } }[];
    users: { username: string; salesCount: number | null }[];
    groups: { name: string; accessType: string; membersCount: number }[];
    albums: { title: string; totalCards: number; category: { name: string } | null }[];
    counts: Record<'cards' | 'users' | 'groups' | 'albums', number>;
  };
}

interface PageBody {
  data: { username?: string; name?: string; title?: string }[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

const get = (path: string, query: Record<string, string>) =>
  request(createApp()).get(`/api/v1/search${path}`).query(query);

async function createUser(key: string, data: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  const user = await prisma.user.create({
    data: {
      name: `Busca ${key}`,
      username: `${TERM}_${key}`,
      email: `busca-${RUN_ID}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
      ...data,
    },
  });
  created.users.push(user.id);
  return user.id;
}

async function createAlbum(title: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
  const album = await prisma.album.create({
    data: { title: `${title} ${TERM}`, categoryId: created.category, status },
  });
  created.albums.push(album.id);
  return album.id;
}

async function createCard(data: Omit<Prisma.CardUncheckedCreateInput, 'categoryId'>) {
  const card = await prisma.card.create({ data: { categoryId: created.category, ...data } });
  created.cards.push(card.id);
  return card.id;
}

async function createGroup(name: string, data: Partial<Prisma.GroupUncheckedCreateInput>) {
  const group = await prisma.group.create({
    data: { name: `${name} ${TERM}`, creatorId: ids.seller, accessType: 'OPEN', ...data },
  });
  created.groups.push(group.id);
  return group.id;
}

async function createListing(status: 'ACTIVE' | 'PAUSED') {
  const listing = await prisma.listing.create({
    data: { sellerId: ids.seller, cardId: ids.card, price: '380.00', status, availableQuantity: 1 },
  });
  created.listings.push(listing.id);
  return listing.id;
}

async function createCompletedSale(listingId: string) {
  const order = await prisma.order.create({
    data: {
      listingId,
      buyerId: ids.buyer,
      sellerId: ids.seller,
      shippingAddressId: ids.address,
      itemsAmount: '380.00',
      totalAmount: '380.00',
      shippingMethod: 'PAC',
      status: 'COMPLETED',
    },
  });
  created.orders.push(order.id);
}

async function createPeople() {
  ids.seller = await createUser('vendedor', { role: 'SELLER' });
  ids.buyer = await createUser('cliente');
  await createUser('admin', { role: 'ADMIN' });
  await createUser('suspenso', { role: 'SELLER', status: 'SUSPENDED' });
  await createUser('bloqueado', { role: 'SELLER', status: 'BLOCKED' });
  await createUser('excluido', { deletedAt: new Date() });
  const address = await prisma.address.create({
    data: {
      userId: ids.buyer,
      label: 'Casa',
      zipCode: '01310-100',
      street: 'Avenida Paulista',
      number: '1',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
  });
  ids.address = address.id;
}

async function createCatalog() {
  const category = await prisma.category.create({
    data: { name: `Pokémon ${TERM}`, slug: `pokemon-${TERM}` },
  });
  created.category = category.id;
  const album = await createAlbum('Destinos Brilhantes');
  await createAlbum('Álbum inativo', 'INACTIVE');
  ids.card = await createCard({ name: `Charizard ${TERM}`, albumId: album });
  await createCard({ name: `Rascunho ${TERM}`, albumId: album, status: 'DRAFT' });
}

async function createCommunity() {
  const open = await createGroup('Clube do Charizard', {});
  await createGroup('Colecionadores SP', { accessType: 'CLOSED', status: 'WARNED' });
  await createGroup('Grupo suspenso', { status: 'SUSPENDED' });
  await createGroup('Grupo excluido', { deletedAt: new Date() });
  await prisma.groupMember.createMany({
    data: [
      { groupId: open, userId: ids.seller },
      { groupId: open, userId: ids.buyer, deletedAt: new Date() },
    ],
  });
}

beforeAll(async () => {
  await createPeople();
  await createCatalog();
  await createCommunity();
  await createCompletedSale(await createListing('ACTIVE'));
  await createListing('PAUSED');
});

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: created.orders } } });
  await prisma.listing.deleteMany({ where: { id: { in: created.listings } } });
  await prisma.groupMember.deleteMany({ where: { groupId: { in: created.groups } } });
  await prisma.group.deleteMany({ where: { id: { in: created.groups } } });
  await prisma.card.deleteMany({ where: { id: { in: created.cards } } });
  await prisma.album.deleteMany({ where: { id: { in: created.albums } } });
  await prisma.category.deleteMany({ where: { id: created.category } });
  await prisma.address.deleteMany({ where: { userId: { in: created.users } } });
  await prisma.user.deleteMany({ where: { id: { in: created.users } } });
});

describe('GET /api/v1/search', () => {
  it('CA1 e CA8: sem token, traz as contagens e os grupos da aba Tudo', async () => {
    const res = await get('', { q: TERM.toUpperCase() });

    const { data } = res.body as SearchBody;
    expect(res.status).toBe(200);
    expect(data.counts).toEqual({ cards: 1, users: 2, groups: 2, albums: 1 });
    expect(data.listings.map(({ card }) => card.name)).toEqual([`Charizard ${TERM}`]);
    expect(data.albums).toEqual([
      expect.objectContaining({ title: `Destinos Brilhantes ${TERM}`, totalCards: 1 }),
    ]);
  });

  it('L3 e L4: o vendedor mostra as vendas concluídas, e o cliente vem sem elas', async () => {
    const { data } = (await get('', { q: TERM })).body as SearchBody;

    expect(data.users).toEqual([
      expect.objectContaining({ username: `${TERM}_cliente`, salesCount: null }),
      expect.objectContaining({ username: `${TERM}_vendedor`, salesCount: 1 }),
    ]);
  });

  it('CA11: o grupo aberto e o fechado vêm com o acesso e os membros ativos', async () => {
    const { data } = (await get('', { q: TERM })).body as SearchBody;

    expect(data.groups).toEqual([
      expect.objectContaining({
        name: `Clube do Charizard ${TERM}`,
        accessType: 'OPEN',
        membersCount: 1,
      }),
      expect.objectContaining({ name: `Colecionadores SP ${TERM}`, accessType: 'CLOSED' }),
    ]);
  });

  it('CA10: anúncio pausado, carta em rascunho, admin, suspensos, bloqueado, excluídos e álbum inativo ficam de fora', async () => {
    const { data } = (await get('', { q: TERM })).body as SearchBody;

    const names = [
      ...data.users.map(({ username }) => username),
      ...data.groups.map(({ name }) => name),
      ...data.albums.map(({ title }) => title),
    ];
    expect(data.listings).toHaveLength(1);
    expect(names.join(' ')).not.toMatch(/admin|suspenso|bloqueado|excluido|inativo/i);
  });

  it('L2: % e _ no termo valem como texto, não como curinga', async () => {
    for (const q of [`%${TERM.slice(1)}`, `_${TERM.slice(1)}`]) {
      const { data } = (await get('', { q })).body as SearchBody;

      expect(data.counts).toEqual({ cards: 0, users: 0, groups: 0, albums: 0 });
      expect(data.listings).toEqual([]);
    }
  });

  it('CA7: termo sem resultado devolve as listas vazias e as contagens zeradas', async () => {
    const { data } = (await get('', { q: `nada ${TERM}` })).body as SearchBody;

    expect(data.counts).toEqual({ cards: 0, users: 0, groups: 0, albums: 0 });
    expect([data.listings, data.users, data.groups, data.albums].flat()).toEqual([]);
  });

  it('CA9: recusa termo de 1 caractere com 400', async () => {
    const res = await get('', { q: 'z' });

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/search/<grupo>', () => {
  it('CA2: a aba Usuários pagina só os usuários', async () => {
    const res = await get('/users', { q: TERM, pageSize: '1', page: '2' });

    const body = res.body as PageBody;
    expect(res.status).toBe(200);
    expect(body.data.map(({ username }) => username)).toEqual([`${TERM}_vendedor`]);
    expect(body.meta).toEqual({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
  });

  it('L10: as abas Grupos e Álbuns começam com 8 por página', async () => {
    const groups = (await get('/groups', { q: TERM })).body as PageBody;
    const albums = (await get('/albums', { q: TERM })).body as PageBody;

    expect(groups.meta).toMatchObject({ pageSize: 8, total: 2 });
    expect(albums.data.map(({ title }) => title)).toEqual([`Destinos Brilhantes ${TERM}`]);
  });
});
