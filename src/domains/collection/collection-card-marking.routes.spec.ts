import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { errorHandler } from '@/shared/errors/error-handler';

import type { CollectionCardMarkingController } from './collection-card-marking.controller';
import { createCollectionCardMarkingRoutes } from './collection-card-marking.routes';

const controller = {
  update: (_req: express.Request, res: express.Response) => {
    res.json({ data: 'update' });
  },
} as unknown as CollectionCardMarkingController;

const app = express().use(createCollectionCardMarkingRoutes(controller)).use(errorHandler);
const bearer = (role: UserRole) => `Bearer ${signAccessToken({ id: crypto.randomUUID(), role })}`;
const patch = () => request(app).patch('/carta-9').send({ status: 'OWNED' });

describe('rota da marcação da carta', () => {
  it('CA8: sem login responde 401', async () => {
    const res = await patch();

    expect(res.status).toBe(401);
  });

  it('R1: o ADMIN recebe 403 (L1)', async () => {
    const res = await patch().set('Authorization', bearer('ADMIN'));

    expect(res.status).toBe(403);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)('R1: o %s chega ao controller', async (role) => {
    const res = await patch().set('Authorization', bearer(role));

    expect(res.body).toEqual({ data: 'update' });
  });
});
