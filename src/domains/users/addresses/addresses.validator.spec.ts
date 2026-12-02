import { describe, expect, it } from 'vitest';

import {
  addressIdParamSchema,
  createAddressBodySchema,
  createAddressSchema,
  updateAddressSchema,
} from './addresses.validator';

const valid = {
  label: 'Casa',
  zipCode: '01310-200',
  street: 'Av. Paulista',
  number: '1800',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};

describe('createAddressSchema', () => {
  it.each([
    ['CEP com 7 dígitos', { zipCode: '0131020' }, 'zipCode'],
    ['UF com 3 letras', { state: 'SPP' }, 'state'],
    ['rua vazia', { street: '  ' }, 'street'],
    ['número vazio', { number: '' }, 'number'],
    ['rótulo com mais de 60', { label: 'x'.repeat(61) }, 'label'],
  ])('CA25: recusa %s', (_name, change, field) => {
    const result = createAddressSchema.safeParse({ ...valid, ...change });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path[0])).toEqual([field]);
  });

  it('CA25: aceita o complemento, grava o CEP com hífen e a UF em maiúsculas', () => {
    const result = createAddressSchema.parse({
      ...valid,
      zipCode: '01310200',
      state: 'sp',
      complement: 'Apto 142',
    });

    expect(result).toMatchObject({ zipCode: '01310-200', state: 'SP', complement: 'Apto 142' });
  });

  it('CA25: complemento vazio vira null', () => {
    expect(createAddressSchema.parse({ ...valid, complement: '' }).complement).toBeNull();
  });
});

describe('createAddressBodySchema', () => {
  it('R14: aceita marcar o novo endereço como principal', () => {
    expect(createAddressBodySchema.parse({ ...valid, isPrimary: true }).isPrimary).toBe(true);
  });
});

describe('updateAddressSchema', () => {
  it('CA6: aceita a edição parcial sem apagar os campos que não vieram', () => {
    expect(updateAddressSchema.parse({ number: '200' })).toEqual({ number: '200' });
  });

  it('R14: só aceita isPrimary true, porque o principal muda pelo make-primary', () => {
    expect(updateAddressSchema.safeParse({ isPrimary: false }).success).toBe(false);
    expect(updateAddressSchema.parse({ isPrimary: true }).isPrimary).toBe(true);
  });
});

describe('addressIdParamSchema', () => {
  it('recusa o id que não é uuid', () => {
    expect(addressIdParamSchema.safeParse({ id: 'abc' }).success).toBe(false);
  });
});
