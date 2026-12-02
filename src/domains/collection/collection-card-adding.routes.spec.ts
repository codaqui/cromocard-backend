import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { errorHandler } from '@/shared/errors/error-handler';

import type { CollectionCardAddingController } from './collection-card-adding.controller';
import { createCollectionCardAddingRoutes } from './collection-card-adding.routes';

const controller = {
  add: (_req: express.Request, res: express.Response) => {
    res.status(201).json({ data: 'add' });
  },
  holding: (_req: express.Request, res: express.Response) => {
    res.json({ data: 'holding' });
  },
} as unknown as CollectionCardAddingController;

const app = express().use(createCollectionCardAddingRoutes(controller)).use(errorHandler);
const bearer = (role: UserRole) => `Bearer ${signAccessToken({ id: crypto.randomUUID(), role })}`;
const post = () => request(app).post('/').send({ cardId: crypto.randomUUID() });
const get = () => request(app).get(`/${crypto.randomUUID()}`);

describe('rotas de adicionar carta à coleção', () => {
  it.each([
    ['POST', post],
    ['GET', get],
  ])('CA6: o %s sem login responde 401', async (_method, call) => {
    expect((await call()).status).toBe(401);
  });

  it.each([
    ['POST', post],
    ['GET', get],
  ])('R1: o %s do ADMIN recebe 403 (L8)', async (_method, call) => {
    expect((await call().set('Authorization', bearer('ADMIN'))).status).toBe(403);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)(
    'R1: o %s chega ao adicionar e à leitura',
    async (role) => {
      const added = await post().set('Authorization', bearer(role));
      const read = await get().set('Authorization', bearer(role));

      expect([added.body, read.body]).toEqual([{ data: 'add' }, { data: 'holding' }]);
    },
  );
});
