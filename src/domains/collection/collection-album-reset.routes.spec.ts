import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { errorHandler } from '@/shared/errors/error-handler';

import type { CollectionAlbumResetController } from './collection-album-reset.controller';
import { createCollectionAlbumResetRoutes } from './collection-album-reset.routes';

const controller = {
  reset: (_req: express.Request, res: express.Response) => {
    res.json({ data: 'reset' });
  },
} as unknown as CollectionAlbumResetController;

const app = express().use(createCollectionAlbumResetRoutes(controller)).use(errorHandler);
const bearer = (role: UserRole) => `Bearer ${signAccessToken({ id: crypto.randomUUID(), role })}`;
const post = () => request(app).post('/copa/reset');

describe('rota de resetar o progresso do álbum', () => {
  it('CA4: sem login responde 401', async () => {
    expect((await post()).status).toBe(401);
  });

  it('R1: o ADMIN recebe 403 (L4)', async () => {
    expect((await post().set('Authorization', bearer('ADMIN'))).status).toBe(403);
  });

  it.each(['CUSTOMER', 'SELLER'] as const)('R1: o %s chega ao controller', async (role) => {
    const res = await post().set('Authorization', bearer(role));

    expect(res.body).toEqual({ data: 'reset' });
  });
});
