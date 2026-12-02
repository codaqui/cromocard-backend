import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { achievementGrantsService } from '@/domains/users/achievements/achievements.module';
import type { Prisma } from '@/generated/prisma/client';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const marker = `conquistas-${crypto.randomUUID().slice(0, 8)}`;
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MINE = '/api/v1/users/me/achievements';
const publicOf = (userId: string) => `/api/v1/profiles/${userId}/achievements`;

const CATALOG = [
  ['Primeiro álbum', 'Adicionou o primeiro álbum', '🏁'],
  ['Álbum completo', 'Completou um álbum', '🏆'],
  ['100 cartas', 'Marcou 100 cartas como possuo', '🃏'],
  ['Primeiro grupo', 'Entrou num grupo da comunidade', '👥'],
  ['Veterano', '1 ano na CromoCard', '⭐'],
] as const;
const NAMES = CATALOG.map(([name]) => name);

interface AchievementBody {
  id: string;
  name: string;
  iconUrl: string | null;
  obtainedAt: string | null;
  criteria?: string;
}

const ids = {
  users: [] as string[],
  albums: [] as string[],
  cards: [] as string[],
  groups: [] as string[],
  achievements: [] as string[],
};
const achievementId: Record<string, string> = {};

async function createUser(key: string, data: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  const user = await prisma.user.create({
    data: {
      name: `${marker} ${key}`,
      email: `${marker}-${key}@cromocard.dev`,
      role: 'CUSTOMER',
      ...data,
    },
  });
  ids.users.push(user.id);
  return { id: user.id, token: signAccessToken({ id: user.id, role: 'CUSTOMER' }) };
}

async function createAlbum(deleted = false) {
  const album = await prisma.album.create({
    data: { title: `${marker} álbum`, deletedAt: deleted ? new Date() : null },
  });
  ids.albums.push(album.id);
  return album.id;
}

async function addAlbum(userId: string, albumId: string, progressPercentage = 10) {
  const collection = await prisma.collection.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  return prisma.userAlbum.create({
    data: { collectionId: collection.id, albumId, progressPercentage },
  });
}

async function addOwnedCards(
  userId: string,
  count: number,
  status: 'OWNED' | 'DUPLICATE' | 'MISSING' = 'OWNED',
) {
  const collection = await prisma.collection.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  const cardIds = Array.from({ length: count }, () => crypto.randomUUID());
  await prisma.card.createMany({
    data: cardIds.map((id, index) => ({ id, name: `${marker} carta ${String(index)}` })),
  });
  ids.cards.push(...cardIds);
  await prisma.collectionCard.createMany({
    data: cardIds.map((cardId) => ({
      collectionId: collection.id,
      cardId,
      status,
    })),
  });
}

async function joinGroup(userId: string, deleted: { group?: boolean; member?: boolean } = {}) {
  const group = await prisma.group.create({
    data: {
      creatorId: userId,
      name: `${marker} grupo`,
      accessType: 'OPEN',
      deletedAt: deleted.group ? new Date() : null,
    },
  });
  ids.groups.push(group.id);
  await prisma.groupMember.create({
    data: { groupId: group.id, userId, deletedAt: deleted.member ? new Date() : null },
  });
}

const earn = (userId: string, name: string, data: { deletedAt?: Date } = {}) =>
  prisma.userAchievement.create({
    data: { userId, achievementId: achievementId[name] ?? '', ...data },
  });

const earnedNames = (userId: string) =>
  prisma.userAchievement
    .findMany({
      where: { userId, deletedAt: null },
      select: { achievement: { select: { name: true } } },
    })
    .then((rows) => rows.map(({ achievement }) => achievement.name).sort());

const getMine = (token: string, path = '') =>
  request(app).get(`${MINE}${path}`).set('Authorization', `Bearer ${token}`);

const catalogOnly = (list: AchievementBody[]) =>
  list.filter(({ name }) => NAMES.includes(name as never));

let gabriel: Awaited<ReturnType<typeof createUser>>;
let tiago: Awaited<ReturnType<typeof createUser>>;
let semConquistas: Awaited<ReturnType<typeof createUser>>;

async function ensureCatalogItem(index: number) {
  const [name, description, icon] = CATALOG[index] ?? CATALOG[0];
  const existing = await prisma.achievement.findUnique({ where: { name } });
  const achievement =
    existing ??
    (await prisma.achievement.create({
      data: {
        name,
        description,
        iconUrl: icon,
        criteria: `critério ${name}`,
        createdAt: new Date(Date.UTC(2020, 0, 1, 0, index)),
      },
    }));
  if (!existing) ids.achievements.push(achievement.id);
  achievementId[name] = achievement.id;
}

beforeAll(async () => {
  for (const index of CATALOG.keys()) await ensureCatalogItem(index);
  gabriel = await createUser('gabriel');
  tiago = await createUser('tiago');
  semConquistas = await createUser('sem-conquistas');
  await earn(gabriel.id, 'Primeiro álbum');
  await earn(gabriel.id, 'Álbum completo');
  await earn(gabriel.id, '100 cartas');
  await earn(gabriel.id, 'Primeiro grupo', { deletedAt: new Date() });
  for (const name of ['Primeiro álbum', 'Álbum completo', '100 cartas']) await earn(tiago.id, name);
  await prisma.collection.create({ data: { userId: tiago.id, isPublic: false } });
});

afterAll(async () => {
  await prisma.userAchievement.deleteMany({ where: { userId: { in: ids.users } } });
  await prisma.collectionCard.deleteMany({ where: { cardId: { in: ids.cards } } });
  await prisma.userAlbum.deleteMany({ where: { albumId: { in: ids.albums } } });
  await prisma.collection.deleteMany({ where: { userId: { in: ids.users } } });
  await prisma.groupMember.deleteMany({ where: { groupId: { in: ids.groups } } });
  await prisma.group.deleteMany({ where: { id: { in: ids.groups } } });
  await prisma.card.deleteMany({ where: { id: { in: ids.cards } } });
  await prisma.album.deleteMany({ where: { id: { in: ids.albums } } });
  await prisma.userAchievement.deleteMany({ where: { achievementId: { in: ids.achievements } } });
  await prisma.achievement.deleteMany({ where: { id: { in: ids.achievements } } });
  await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
});

describe('GET /api/v1/users/me/achievements', () => {
  it('CA7: sem login responde 401', async () => {
    const res = await request(app).get(MINE);

    expect(res.status).toBe(401);
  });

  it('CA1 e CA11: o cliente (não admin) vê as cinco na ordem, 3 obtidas com a data', async () => {
    const res = await getMine(gabriel.token);

    expect(res.status).toBe(200);
    const list = catalogOnly((res.body as { data: AchievementBody[] }).data);
    expect(list.map(({ name }) => name)).toEqual(NAMES);
    expect(list.map(({ obtainedAt }) => obtainedAt !== null)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(list[1]).toMatchObject({
      name: 'Álbum completo',
      iconUrl: expect.any(String) as string,
    });
  });

  it('CA6: a conquista com a linha excluída aparece como não obtida', async () => {
    const res = await getMine(gabriel.token);

    const group = (res.body as { data: AchievementBody[] }).data.find(
      ({ name }) => name === 'Primeiro grupo',
    );
    expect(group?.obtainedAt).toBeNull();
  });

  it('CA16: uma conquista excluída do catálogo some da vitrine', async () => {
    const extra = await prisma.achievement.create({
      data: { name: `${marker} extra`, description: 'extra', criteria: 'extra' },
    });
    ids.achievements.push(extra.id);
    const before = (await getMine(gabriel.token)).body as { data: AchievementBody[] };
    await prisma.achievement.update({ where: { id: extra.id }, data: { deletedAt: new Date() } });
    const after = (await getMine(gabriel.token)).body as { data: AchievementBody[] };

    expect(before.data.some(({ id }) => id === extra.id)).toBe(true);
    expect(after.data.some(({ id }) => id === extra.id)).toBe(false);
    expect(after.data).toHaveLength(before.data.length - 1);
  });
});

describe('GET /api/v1/users/me/achievements/:achievementId', () => {
  it('CA3: traz o critério e a data de uma obtida, e data nula numa não obtida', async () => {
    const obtained = await getMine(gabriel.token, `/${achievementId['Álbum completo'] ?? ''}`);
    const missing = await getMine(gabriel.token, `/${achievementId.Veterano ?? ''}`);

    expect(obtained.status).toBe(200);
    expect((obtained.body as { data: AchievementBody }).data).toMatchObject({
      name: 'Álbum completo',
      criteria: expect.any(String) as string,
      obtainedAt: expect.any(String) as string,
    });
    expect((missing.body as { data: AchievementBody }).data.obtainedAt).toBeNull();
  });

  it('CA5: conquista excluída responde 404 ACHIEVEMENT_NOT_FOUND com o aviso', async () => {
    const gone = await prisma.achievement.create({
      data: { name: `${marker} excluída`, description: 'x', criteria: 'x', deletedAt: new Date() },
    });
    ids.achievements.push(gone.id);

    const res = await getMine(gabriel.token, `/${gone.id}`);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      error: 'ACHIEVEMENT_NOT_FOUND',
      message: 'Os detalhes desta conquista não podem ser exibidos.',
    });
  });

  it('responde 400 quando o id não é UUID', async () => {
    const res = await getMine(gabriel.token, '/abc');

    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/profiles/:userId/achievements', () => {
  it('CA2: sem login, mostra só as 3 obtidas, mesmo com a coleção privada', async () => {
    const res = await request(app).get(publicOf(tiago.id));

    expect(res.status).toBe(200);
    expect((res.body as { data: AchievementBody[] }).data.map(({ name }) => name)).toEqual([
      'Primeiro álbum',
      'Álbum completo',
      '100 cartas',
    ]);
  });

  it('CA6: a linha excluída não aparece no perfil público', async () => {
    const res = await request(app).get(publicOf(gabriel.id));

    const names = (res.body as { data: AchievementBody[] }).data.map(({ name }) => name);
    expect(names).not.toContain('Primeiro grupo');
  });

  it('CA14: sem conquistas, a lista vem vazia', async () => {
    const res = await request(app).get(publicOf(semConquistas.id));

    expect(res.status).toBe(200);
    expect((res.body as { data: AchievementBody[] }).data).toEqual([]);
  });

  it('CA8: conta excluída, suspensa, bloqueada ou inexistente responde 404 PROFILE_NOT_FOUND', async () => {
    const deleted = await createUser('excluida', { deletedAt: new Date() });
    const suspended = await createUser('suspensa', { status: 'SUSPENDED' });
    const blocked = await createUser('bloqueada', { status: 'BLOCKED' });

    for (const userId of [deleted.id, suspended.id, blocked.id, crypto.randomUUID()]) {
      const res = await request(app).get(publicOf(userId));
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ error: 'PROFILE_NOT_FOUND' });
    }
  });

  it('CA3 e CA5: detalhe público de obtida traz o critério; de não obtida responde 404', async () => {
    const obtained = await request(app).get(
      `${publicOf(tiago.id)}/${achievementId['Primeiro álbum'] ?? ''}`,
    );
    const missing = await request(app).get(`${publicOf(tiago.id)}/${achievementId.Veterano ?? ''}`);

    expect(obtained.status).toBe(200);
    expect((obtained.body as { data: AchievementBody }).data.criteria).toEqual(expect.any(String));
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ error: 'ACHIEVEMENT_NOT_FOUND' });
  });

  it('responde 400 quando o userId não é UUID', async () => {
    const res = await request(app).get('/api/v1/profiles/abc/achievements');

    expect(res.status).toBe(400);
  });
});

describe('concessão diária das conquistas (ADR-091)', () => {
  it('CA12: concede "Primeiro álbum" uma vez só e não retira depois que o álbum sai', async () => {
    const colecionador = await createUser('primeiro-album');
    const userAlbum = await addAlbum(colecionador.id, await createAlbum());

    await achievementGrantsService.grantEarned();
    await achievementGrantsService.grantEarned();
    await prisma.userAlbum.update({ where: { id: userAlbum.id }, data: { deletedAt: new Date() } });
    await achievementGrantsService.grantEarned();

    const rows = await prisma.userAchievement.findMany({ where: { userId: colecionador.id } });
    expect(rows).toHaveLength(1);
    expect(await earnedNames(colecionador.id)).toEqual(['Primeiro álbum']);
  });

  it('CA13: concede "Veterano", "100 cartas", "Primeiro grupo" e "Álbum completo"; excluído não ganha', async () => {
    const veterano = await createUser('veterano', {
      createdAt: new Date(Date.now() - 366 * DAY_IN_MS),
    });
    await addOwnedCards(veterano.id, 100);
    await joinGroup(veterano.id);
    await addAlbum(veterano.id, await createAlbum(), 100);
    const excluido = await createUser('excluido', { deletedAt: new Date() });
    await addAlbum(excluido.id, await createAlbum());

    await achievementGrantsService.grantEarned();

    expect(await earnedNames(veterano.id)).toEqual(
      ['100 cartas', 'Primeiro grupo', 'Primeiro álbum', 'Veterano', 'Álbum completo'].sort(),
    );
    expect(await earnedNames(excluido.id)).toEqual([]);
  });

  it('CA15: suspenso e álbum do catálogo excluído não concedem "Primeiro álbum"', async () => {
    const suspenso = await createUser('suspenso-job', { status: 'SUSPENDED' });
    await addAlbum(suspenso.id, await createAlbum());
    const semAlbumAtivo = await createUser('album-excluido');
    await addAlbum(semAlbumAtivo.id, await createAlbum(true));

    await achievementGrantsService.grantEarned();

    expect(await earnedNames(suspenso.id)).toEqual([]);
    expect(await earnedNames(semAlbumAtivo.id)).toEqual([]);
  });

  it('R13 (L12): repetidas contam para "100 cartas" e faltantes não', async () => {
    const comRepetidas = await createUser('repetidas');
    await addOwnedCards(comRepetidas.id, 50);
    await addOwnedCards(comRepetidas.id, 50, 'DUPLICATE');
    const soFaltantes = await createUser('faltantes');
    await addOwnedCards(soFaltantes.id, 100, 'MISSING');

    await achievementGrantsService.grantEarned();

    expect(await earnedNames(comRepetidas.id)).toContain('100 cartas');
    expect(await earnedNames(soFaltantes.id)).toEqual([]);
  });

  it('R13 (L12): álbum removido da coleção, vínculo de grupo excluído e grupo excluído não concedem', async () => {
    const albumRemovido = await createUser('album-removido');
    const userAlbum = await addAlbum(albumRemovido.id, await createAlbum());
    await prisma.userAlbum.update({ where: { id: userAlbum.id }, data: { deletedAt: new Date() } });
    const saiuDoGrupo = await createUser('saiu-do-grupo');
    await joinGroup(saiuDoGrupo.id, { member: true });
    const grupoExcluido = await createUser('grupo-excluido');
    await joinGroup(grupoExcluido.id, { group: true });

    await achievementGrantsService.grantEarned();

    expect(await earnedNames(albumRemovido.id)).toEqual([]);
    expect(await earnedNames(saiuDoGrupo.id)).toEqual([]);
    expect(await earnedNames(grupoExcluido.id)).toEqual([]);
  });

  it('R13: a conquista com a linha excluída não é concedida de novo', async () => {
    const removida = await createUser('linha-removida');
    await addAlbum(removida.id, await createAlbum());
    await earn(removida.id, 'Primeiro álbum', { deletedAt: new Date() });

    await achievementGrantsService.grantEarned();

    const rows = await prisma.userAchievement.findMany({ where: { userId: removida.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.deletedAt).toBeInstanceOf(Date);
  });

  it('CA13: 99 cartas não bastam para "100 cartas"', async () => {
    const quase = await createUser('noventa-e-nove');
    await addOwnedCards(quase.id, 99);

    await achievementGrantsService.grantEarned();

    expect(await earnedNames(quase.id)).not.toContain('100 cartas');
  });
});
