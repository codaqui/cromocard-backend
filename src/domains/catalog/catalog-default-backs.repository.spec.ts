import { describe, expect, it } from 'vitest';

import type { PrismaClient } from '@/generated/prisma/client';

import { PrismaDefaultBacksRepository } from './catalog-default-backs.repository';

const CATEGORY_ID = '0190a000-0000-7002-865d-549080e0beea';
const BACK_URL = 'http://localhost:3000/uploads/cards/verso.png';

function repositoryWith(value: string | undefined) {
  const where: unknown[] = [];
  const prisma = {
    globalSetting: {
      findFirst: (args: { where: unknown }) => {
        where.push(args.where);
        return Promise.resolve(value === undefined ? null : { value });
      },
    },
  } as unknown as PrismaClient;
  return { repository: new PrismaDefaultBacksRepository(prisma), where };
}

describe('PrismaDefaultBacksRepository', () => {
  it('CCD106 R9: lê o verso de cada categoria da chave catalog.default_backs não excluída', async () => {
    const { repository, where } = repositoryWith(JSON.stringify({ [CATEGORY_ID]: BACK_URL }));

    expect(await repository.read()).toEqual({ [CATEGORY_ID]: BACK_URL });
    expect(where).toEqual([{ key: 'catalog.default_backs', deletedAt: null }]);
  });

  it('sem a chave, não há verso padrão', async () => {
    expect(await repositoryWith(undefined).repository.read()).toEqual({});
  });

  it('valor fora do formato ou JSON quebrado não vira verso padrão', async () => {
    expect(await repositoryWith(JSON.stringify({ x: 'não é url' })).repository.read()).toEqual({});
    expect(await repositoryWith('{quebrado').repository.read()).toEqual({});
  });
});
