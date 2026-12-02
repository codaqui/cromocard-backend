import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures, type TestUser } from './marketplace-fixtures';

const app = createApp();
const fixtures = new MarketplaceFixtures(`enderecos-${crypto.randomUUID().slice(0, 8)}`);
const ADDRESSES = '/api/v1/me/addresses';
let buyer: TestUser;
let other: TestUser;

interface AddressBody {
  label: string;
  zipCode: string;
  isPrimary: boolean;
}

const newAddress = {
  label: 'Apartamento Bela Vista',
  zipCode: '01310200',
  street: 'Av. Paulista',
  number: '1800',
  complement: 'Apto 142',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

const post = (user: TestUser, body: object) =>
  request(app).post(ADDRESSES).set('Authorization', `Bearer ${user.token}`).send(body);

beforeAll(async () => {
  await fixtures.setup();
  buyer = await fixtures.createUser('ana');
  other = await fixtures.createUser('bruno');
  await fixtures.createAddress(other, { label: 'Casa do Bruno' });
});

afterAll(() => fixtures.cleanup());

describe('/api/v1/me/addresses', () => {
  it('CA25: cadastra o primeiro endereço como principal e devolve 201', async () => {
    const res = await post(buyer, newAddress);

    expect(res.status).toBe(201);
    expect((res.body as { data: AddressBody }).data).toMatchObject({
      zipCode: '01310-200',
      isPrimary: true,
    });
  });

  it('CA25: lista só os endereços do próprio usuário, o principal primeiro', async () => {
    await post(buyer, { ...newAddress, label: 'Studio Campinas' });

    const res = await request(app).get(ADDRESSES).set('Authorization', `Bearer ${buyer.token}`);

    const labels = (res.body as { data: AddressBody[] }).data.map(({ label }) => label);
    expect(labels).toEqual(['Apartamento Bela Vista', 'Studio Campinas']);
  });

  it('CA25: campo obrigatório vazio responde 400 e não grava', async () => {
    const res = await post(buyer, { ...newAddress, label: 'Sem rua', street: '' });
    const list = await request(app).get(ADDRESSES).set('Authorization', `Bearer ${buyer.token}`);

    expect(res.status).toBe(400);
    expect((list.body as { data: AddressBody[] }).data).toHaveLength(2);
  });

  it('R26: sem token responde 401', async () => {
    expect((await request(app).get(ADDRESSES)).status).toBe(401);
  });
});

describe('/api/v1/me/addresses/:id (CCD048)', () => {
  const asUser = (user: TestUser, req: request.Test) =>
    req.set('Authorization', `Bearer ${user.token}`);
  const listOf = async (user: TestUser) =>
    ((await asUser(user, request(app).get(ADDRESSES))).body as { data: AddressBody[] }).data;
  const labelsAndPrimary = (list: AddressBody[]) =>
    list.map(({ label, isPrimary }) => [label, isPrimary]);

  let ana: TestUser;
  let home: string;
  let studio: string;

  beforeAll(async () => {
    ana = await fixtures.createUser('ana-perfil');
    home = await fixtures.createAddress(ana, { label: 'Casa' });
    studio = await fixtures.createAddress(ana, { label: 'Studio Campinas', isPrimary: false });
  });

  it('CA6: o endereço novo marcado como principal tira a marcação do anterior', async () => {
    const res = await post(ana, { ...newAddress, label: 'Escritório', isPrimary: true });

    expect(res.status).toBe(201);
    expect(labelsAndPrimary(await listOf(ana))).toEqual([
      ['Escritório', true],
      ['Casa', false],
      ['Studio Campinas', false],
    ]);
  });

  it('CA9: "Tornar Padrão" devolve a lista com o novo principal', async () => {
    const res = await asUser(ana, request(app).post(`${ADDRESSES}/${home}/make-primary`));

    expect(res.status).toBe(200);
    expect(labelsAndPrimary((res.body as { data: AddressBody[] }).data)).toEqual([
      ['Casa', true],
      ['Studio Campinas', false],
      ['Escritório', false],
    ]);
  });

  it('CA7: o endereço sem número responde 400 e não muda nada', async () => {
    const res = await asUser(ana, request(app).patch(`${ADDRESSES}/${studio}`)).send({
      number: '',
    });

    expect(res.status).toBe(400);
  });

  it('CA8: editar o complemento do endereço sem pedido atualiza o próprio registro', async () => {
    const res = await asUser(ana, request(app).patch(`${ADDRESSES}/${studio}`)).send({
      complement: 'Sala 14',
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ data: { id: studio, complement: 'Sala 14' } });
  });

  it('CA23: editar o endereço usado em pedido grava um novo, e o pedido fica no original', async () => {
    const seller = await fixtures.createUser('vendedor-perfil', 'SELLER');
    const order = await prisma.order.create({
      data: {
        listingId: await fixtures.createListing(seller),
        buyerId: ana.id,
        sellerId: seller.id,
        shippingAddressId: home,
        itemsAmount: '1750.00',
        shippingAmount: '38.40',
        totalAmount: '1788.40',
        shippingMethod: 'Correios SEDEX',
      },
    });

    const res = await asUser(ana, request(app).patch(`${ADDRESSES}/${home}`)).send({
      number: '1200',
    });

    const updated = (res.body as { data: AddressBody & { id: string; number: string } }).data;
    expect(res.status).toBe(200);
    expect(updated.id).not.toBe(home);
    expect(updated).toMatchObject({ number: '1200', isPrimary: true });
    await expect(prisma.address.findUnique({ where: { id: home } })).resolves.toMatchObject({
      number: '1000',
      deletedAt: expect.any(Date) as Date,
    });
    await expect(prisma.order.findUnique({ where: { id: order.id } })).resolves.toMatchObject({
      shippingAddressId: home,
    });
  });

  it('CA11: remover o principal responde 422 e não muda nada', async () => {
    const [primary] = await listOf(ana);
    const primaryId = (primary as AddressBody & { id: string }).id;

    const res = await asUser(ana, request(app).delete(`${ADDRESSES}/${primaryId}`));

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'PRIMARY_ADDRESS_REQUIRED' });
  });

  it('CA10: remover o secundário preenche deleted_at e tira o endereço da lista', async () => {
    const res = await asUser(ana, request(app).delete(`${ADDRESSES}/${studio}`));

    expect(res.status).toBe(204);
    expect((await listOf(ana)).map(({ label }) => label)).not.toContain('Studio Campinas');
    await expect(prisma.address.findUnique({ where: { id: studio } })).resolves.toMatchObject({
      deletedAt: expect.any(Date) as Date,
    });
  });

  it('CA12: editar, tornar padrão e remover exigem login e recusam o ADMIN', async () => {
    const admin = await fixtures.createUser('admin-rotas', 'ADMIN');
    const routes = [
      () => request(app).patch(`${ADDRESSES}/${home}`).send({ number: '1' }),
      () => request(app).post(`${ADDRESSES}/${home}/make-primary`),
      () => request(app).delete(`${ADDRESSES}/${home}`),
    ];

    const anonymous = await Promise.all(routes.map((route) => route()));
    const asAdmin = await Promise.all(routes.map((route) => asUser(admin, route())));

    expect(anonymous.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(asAdmin.map(({ status }) => status)).toEqual([403, 403, 403]);
  });

  it('CA12: o endereço de outra conta responde 404 e o ADMIN recebe 403', async () => {
    const bruno = await fixtures.createUser('bruno-perfil');
    const brunoHome = await fixtures.createAddress(bruno, { label: 'Casa' });
    const admin = await fixtures.createUser('admin-perfil', 'ADMIN');

    const foreign = await asUser(ana, request(app).patch(`${ADDRESSES}/${brunoHome}`)).send({
      number: '1',
    });
    const forbidden = await asUser(admin, request(app).get(ADDRESSES));

    expect(foreign.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});
