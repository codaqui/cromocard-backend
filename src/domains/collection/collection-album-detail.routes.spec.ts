import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { errorHandler } from '@/shared/errors/error-handler';

import type { CollectionAlbumDetailController } from './collection-album-detail.controller';
import { createCollectionAlbumDetailRoutes } from './collection-album-detail.routes';

const reached = (name: string) => (_req: express.Request, res: express.Response) => {
  res.json({ data: name });
};

const controller = {
  getAlbum: reached('getAlbum'),
  listCards: reached('listCards'),
} as unknown as CollectionAlbumDetailController;

const app = express().use(createCollectionAlbumDetailRoutes(controller)).use(errorHandler);
const bearer = (role: UserRole) => `Bearer ${signAccessToken({ id: crypto.randomUUID(), role })}`;

describe.each([
  ['/copa', 'getAlbum'],
  ['/copa/cards', 'listCards'],
])('rota do detalhe do álbum %s', (path, handler) => {
  it('CA6: sem login responde 401', async () => {
    const res = await request(app).get(path);

    expect(res.status).toBe(401);
  });

  it('R1: o ADMIN recebe 403 (L1)', async () => {
    const res = await request(app).get(path).set('Authorization', bearer('ADMIN'));

    expect(res.status).toBe(403);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)('R1: o %s chega ao controller', async (role) => {
    const res = await request(app).get(path).set('Authorization', bearer(role));

    expect(res.body).toEqual({ data: handler });
  });
});
