import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { errorHandler } from '@/shared/errors/error-handler';

import type { CollectionAlbumShareController } from './collection-album-share.controller';
import {
  createCollectionAlbumShareRoutes,
  createSharedAlbumRoutes,
} from './collection-album-share.routes';

const reached = (name: string) => (_req: express.Request, res: express.Response) => {
  res.json({ data: name });
};

const controller = {
  getShare: reached('getShare'),
  updateShare: reached('updateShare'),
  getSharedAlbum: reached('getSharedAlbum'),
} as unknown as CollectionAlbumShareController;

const own = express().use(createCollectionAlbumShareRoutes(controller)).use(errorHandler);
const shared = express().use(createSharedAlbumRoutes(controller)).use(errorHandler);
const bearer = (role: UserRole) => `Bearer ${signAccessToken({ id: crypto.randomUUID(), role })}`;

describe.each([
  ['get', 'getShare'],
  ['patch', 'updateShare'],
] as const)('rota %s /:albumId/share', (method, handler) => {
  it('CA9: sem login responde 401', async () => {
    const res = await request(own)[method]('/copa/share');

    expect(res.status).toBe(401);
  });

  it('R1: o ADMIN recebe 403 (L11)', async () => {
    const res = await request(own)[method]('/copa/share').set('Authorization', bearer('ADMIN'));

    expect(res.status).toBe(403);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)('R1: o %s chega ao controller', async (role) => {
    const res = await request(own)[method]('/copa/share').set('Authorization', bearer(role));

    expect(res.body).toEqual({ data: handler });
  });
});

describe('rota pública /:username/albums/:albumId', () => {
  it('R9: abre sem login', async () => {
    const res = await request(shared).get('/elisa.raras/albums/copa');

    expect(res.body).toEqual({ data: 'getSharedAlbum' });
  });
});
