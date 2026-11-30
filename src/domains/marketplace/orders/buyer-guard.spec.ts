import { describe, expect, it } from 'vitest';

import { UserStatus } from '@/generated/prisma/enums';

import { BuyerGuard } from './buyer-guard';
import type { Buyer } from './buyers.repository';

const guardWith = (buyer: Buyer | null) =>
  new BuyerGuard({ findById: () => Promise.resolve(buyer) });
const ana: Buyer = { id: 'ana', status: UserStatus.ACTIVE, cpf: null, deletedAt: null };

describe('BuyerGuard', () => {
  it('CA13: devolve o comprador ativo', async () => {
    await expect(guardWith(ana).activeBuyer('ana')).resolves.toEqual(ana);
  });

  it.each([
    ['suspenso', { ...ana, status: UserStatus.SUSPENDED }],
    ['bloqueado', { ...ana, status: UserStatus.BLOCKED }],
    ['excluído', { ...ana, deletedAt: new Date() }],
    ['inexistente', null],
  ])('CA13: recusa o comprador %s com 403 ACCOUNT_INACTIVE', async (_name, buyer) => {
    await expect(guardWith(buyer).activeBuyer('ana')).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_INACTIVE',
    });
  });
});
