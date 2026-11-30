import { describe, expect, it } from 'vitest';

import type { Address, AddressesRepository } from './addresses.repository';
import { AddressesService } from './addresses.service';
import { createAddressSchema } from './addresses.validator';

const USER = 'user-1';

function memoryRepository(initial: Address[] = []): AddressesRepository {
  const rows = [...initial];
  return {
    listByUser: () =>
      Promise.resolve([...rows].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))),
    findOwned: (_userId, id) => Promise.resolve(rows.find((row) => row.id === id) ?? null),
    create: (_userId, input) => {
      const address = { ...input, id: `addr-${rows.length + 1}` };
      rows.push(address);
      return Promise.resolve(address);
    },
  };
}

const input = createAddressSchema.parse({
  label: 'Studio Campinas',
  zipCode: '13010000',
  street: 'Rua das Flores',
  number: '45',
  neighborhood: 'Centro',
  city: 'Campinas',
  state: 'sp',
});

describe('AddressesService', () => {
  it('CA25: o primeiro endereço do usuário nasce principal', async () => {
    const service = new AddressesService(memoryRepository());

    const address = await service.create(USER, input);

    expect(address).toMatchObject({
      isPrimary: true,
      zipCode: '13010-000',
      state: 'SP',
      complement: null,
    });
  });

  it('CA25: os seguintes não tiram o principal de quem já tem', async () => {
    const service = new AddressesService(memoryRepository());
    await service.create(USER, input);

    const second = await service.create(USER, { ...input, label: 'Trabalho' });
    const list = await service.list(USER);

    expect(second.isPrimary).toBe(false);
    expect(list.map(({ label, isPrimary }) => [label, isPrimary])).toEqual([
      ['Studio Campinas', true],
      ['Trabalho', false],
    ]);
  });
});

describe('AddressesService.findOwned', () => {
  it('CA25: devolve o endereço do usuário', async () => {
    const service = new AddressesService(memoryRepository());
    const created = await service.create(USER, input);

    await expect(service.findOwned(USER, created.id)).resolves.toMatchObject({
      label: 'Studio Campinas',
    });
  });

  it('R26: endereço que não é do usuário responde ADDRESS_NOT_FOUND', async () => {
    const service = new AddressesService(memoryRepository());

    await expect(service.findOwned(USER, 'outro')).rejects.toMatchObject({
      statusCode: 404,
      code: 'ADDRESS_NOT_FOUND',
    });
  });
});

describe('createAddressSchema', () => {
  const valid = {
    label: 'Casa',
    zipCode: '01310-200',
    street: 'Av. Paulista',
    number: '1800',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  };

  it.each([
    ['CEP com 7 dígitos', { zipCode: '0131020' }, 'zipCode'],
    ['UF com 3 letras', { state: 'SPP' }, 'state'],
    ['rua vazia', { street: '  ' }, 'street'],
    ['rótulo com mais de 60', { label: 'x'.repeat(61) }, 'label'],
  ])('CA25: recusa %s', (_name, change, field) => {
    const result = createAddressSchema.safeParse({ ...valid, ...change });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path[0])).toEqual([field]);
  });

  it('CA25: aceita o complemento e grava o CEP com hífen', () => {
    const result = createAddressSchema.parse({
      ...valid,
      zipCode: '01310200',
      complement: 'Apto 142',
    });

    expect(result).toMatchObject({ zipCode: '01310-200', complement: 'Apto 142' });
  });
});
