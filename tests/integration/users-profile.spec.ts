import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

interface ProfileBody {
  id: string;
  name: string;
  username: string | null;
  phone: string | null;
  profile: { bio: string | null; avatarUrl: string | null };
}

interface ErrorBody {
  error: string;
  details?: { field: string }[];
}

const app = createApp();
const ME = '/api/v1/users/me';
const createdUserIds: string[] = [];
const suffix = crypto.randomUUID().slice(0, 8);

async function createUser(role: UserRole = 'CUSTOMER', username: string | null = null) {
  const user = await prisma.user.create({
    data: {
      name: 'Ana Colecionadora',
      email: `perfil-${crypto.randomUUID()}@cromocard.dev`,
      role,
      username,
      emailVerified: true,
    },
  });
  createdUserIds.push(user.id);
  return user;
}

const bearer = (user: { id: string; role: UserRole }) =>
  `Bearer ${signAccessToken({ id: user.id, role: user.role })}`;

const patchMe = (user: { id: string; role: UserRole }, body: object) =>
  request(app).patch(ME).set('Authorization', bearer(user)).send(body);

const jpeg = (bytes: number) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes)]);

afterAll(async () => {
  await prisma.profile.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe('PATCH /api/v1/users/me (CCD048)', () => {
  it('CA1: grava a bio no perfil e devolve o perfil atualizado', async () => {
    const ana = await createUser();

    const res = await patchMe(ana, { bio: 'Coleciono Pokémon TCG e figurinhas da Copa.' });

    expect(res.status).toBe(200);
    expect((res.body as { data: ProfileBody }).data.profile.bio).toBe(
      'Coleciono Pokémon TCG e figurinhas da Copa.',
    );
    await expect(prisma.profile.findUnique({ where: { userId: ana.id } })).resolves.toMatchObject({
      bio: 'Coleciono Pokémon TCG e figurinhas da Copa.',
    });
  });

  it('CA2: nome vazio responde 400 com o campo name e não grava nada', async () => {
    const ana = await createUser();

    const res = await patchMe(ana, { name: '', bio: 'não deve gravar' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).details?.map(({ field }) => field)).toContain('name');
    await expect(prisma.profile.findUnique({ where: { userId: ana.id } })).resolves.toBeNull();
  });

  it('CA3: @ usado por outra conta, mesmo excluída, responde 409 com o campo username', async () => {
    const elisa = await createUser('CUSTOMER', `elisa.${suffix}`);
    await prisma.user.update({ where: { id: elisa.id }, data: { deletedAt: new Date() } });
    const ana = await createUser();

    const res = await patchMe(ana, { username: `elisa.${suffix}` });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'USERNAME_TAKEN', details: [{ field: 'username' }] });
  });

  it('CA20: recusa o @ fora do formato e aceita o novo @', async () => {
    const ana = await createUser('SELLER', `ana.${suffix}`);

    const invalid = await patchMe(ana, { username: 'Ana Colecionadora!' });
    const valid = await patchMe(ana, { username: `ana.tcg.${suffix}` });

    expect(invalid.status).toBe(400);
    expect(valid.status).toBe(200);
    expect((valid.body as { data: ProfileBody }).data.username).toBe(`ana.tcg.${suffix}`);
  });

  it('CA25: o @ definido não pode ficar em branco', async () => {
    const ana = await createUser('CUSTOMER', `apaga.${suffix}`);

    const res = await patchMe(ana, { username: '' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).details?.map(({ field }) => field)).toEqual(['username']);
  });

  it('ADR-015: o perfil excluído não aparece e a edição restaura a linha', async () => {
    const ana = await createUser();
    await prisma.profile.create({
      data: { userId: ana.id, bio: 'Bio antiga', deletedAt: new Date() },
    });

    const before = await request(app).get(ME).set('Authorization', bearer(ana));
    const updated = await request(app)
      .patch(ME)
      .set('Authorization', bearer(ana))
      .send({ bio: 'Bio nova' });

    expect((before.body as { data: ProfileBody }).data.profile).toEqual({
      bio: null,
      avatarUrl: null,
    });
    expect((updated.body as { data: ProfileBody }).data.profile.bio).toBe('Bio nova');
    await expect(prisma.profile.findUnique({ where: { userId: ana.id } })).resolves.toMatchObject({
      bio: 'Bio nova',
      deletedAt: null,
    });
  });

  it('CA12: sem token responde 401 e o ADMIN recebe 403, mas o ADMIN ainda lê /users/me', async () => {
    const admin = await createUser('ADMIN');

    const anonymous = await request(app).patch(ME).send({ name: 'X' });
    const forbidden = await patchMe(admin, { name: 'Admin Novo' });
    const read = await request(app).get(ME).set('Authorization', bearer(admin));

    expect(anonymous.status).toBe(401);
    expect(forbidden.status).toBe(403);
    expect(read.status).toBe(200);
    expect((read.body as { data: ProfileBody }).data.profile).toEqual({
      bio: null,
      avatarUrl: null,
    });
  });
});

describe('/api/v1/users/me/avatar (CCD048)', () => {
  const upload = (user: { id: string; role: UserRole }, content: Buffer, name: string) =>
    request(app)
      .post(`${ME}/avatar`)
      .set('Authorization', bearer(user))
      .attach('file', content, name);

  it('CA5: grava o JPG de 2 MB e recusa o GIF (400) e o JPG de 6 MB (413)', async () => {
    const ana = await createUser();

    const saved = await upload(ana, jpeg(2 * 1024 * 1024), 'foto.jpg');
    const gif = await upload(ana, Buffer.from('GIF89a'), 'foto.gif');
    const tooLarge = await upload(ana, jpeg(6 * 1024 * 1024), 'grande.jpg');

    const avatarUrl = (saved.body as { data: ProfileBody }).data.profile.avatarUrl;
    expect(saved.status).toBe(200);
    expect(avatarUrl).toMatch(new RegExp(`/avatars/${ana.id}/`));
    expect(gif.status).toBe(400);
    expect(tooLarge.status).toBe(413);
    await expect(prisma.profile.findUnique({ where: { userId: ana.id } })).resolves.toMatchObject({
      avatarUrl,
    });
  });

  it('CA5: enviar sem arquivo responde 400 com o campo file e não grava nada', async () => {
    const ana = await createUser();

    const res = await request(app)
      .post(`${ME}/avatar`)
      .set('Authorization', bearer(ana))
      .field('nome', 'sem arquivo');

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).details?.map(({ field }) => field)).toEqual(['file']);
    await expect(prisma.profile.findUnique({ where: { userId: ana.id } })).resolves.toBeNull();
  });

  it('CA21: remover a foto deixa o avatar nulo', async () => {
    const ana = await createUser();
    await upload(ana, jpeg(10), 'foto.jpg');

    const res = await request(app).delete(`${ME}/avatar`).set('Authorization', bearer(ana));

    expect(res.status).toBe(200);
    expect((res.body as { data: ProfileBody }).data.profile.avatarUrl).toBeNull();
  });

  it('CA12: o ADMIN não envia nem remove foto de perfil', async () => {
    const admin = await createUser('ADMIN');

    const res = await upload(admin, jpeg(10), 'foto.jpg');
    const removed = await request(app).delete(`${ME}/avatar`).set('Authorization', bearer(admin));

    expect([res.status, removed.status]).toEqual([403, 403]);
  });

  it('CA12: sem token, enviar e remover a foto respondem 401', async () => {
    const sent = await request(app).post(`${ME}/avatar`).attach('file', jpeg(10), 'foto.jpg');
    const removed = await request(app).delete(`${ME}/avatar`);

    expect([sent.status, removed.status]).toEqual([401, 401]);
  });
});
