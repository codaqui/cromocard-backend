import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';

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
