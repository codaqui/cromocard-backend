import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { prisma } from '@/lib/prisma';

const RUN_ID = crypto.randomUUID().slice(0, 8);
const created: string[] = [];

async function createCategory(name: string, data: { isDefault: boolean; displayOrder: number }) {
  const category = await prisma.category.create({
    data: { name: `${name} ${RUN_ID}`, slug: `${name}-${RUN_ID}`.toLowerCase(), ...data },
  });
  created.push(category.id);
  return category;
}

interface DefaultCategoriesBody {
  data: { id: string; name: string; slug: string }[];
}

describe('GET /api/v1/categories/default', () => {
  beforeAll(async () => {
    await createCategory('Segunda', { isDefault: true, displayOrder: 9999 });
    await createCategory('Primeira', { isDefault: true, displayOrder: 9998 });
    await createCategory('Fora', { isDefault: false, displayOrder: 0 });
  });

  afterAll(async () => {
    await prisma.category.deleteMany({ where: { id: { in: created } } });
  });

  it('CCD078 CA9: responde sem token só as categorias padrão, na ordem de exibição', async () => {
    const res = await request(createApp()).get('/api/v1/categories/default');

    const { data } = res.body as DefaultCategoriesBody;
    const mine = data.filter(({ name }) => name.endsWith(RUN_ID)).map(({ name }) => name);
    expect(res.status).toBe(200);
    expect(mine).toEqual([`Primeira ${RUN_ID}`, `Segunda ${RUN_ID}`]);
    expect(Object.keys(data[0] ?? {})).toEqual(['id', 'name', 'slug']);
  });
});
