import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app';
import { auditLogService } from '@/domains/admin/audit-logs/audit-logs.module';
import { PrismaCardsRepository } from '@/domains/catalog/catalog-cards.repository';
import { CARD_COUNTS_TTL_AFTER_WRITE_MS } from '@/domains/catalog/catalog-category-counts.cache';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

const app = createApp();
const BASE = '/api/v1/admin/catalog';
const MARKER = `rascunho-${crypto.randomUUID().slice(0, 8)}`;
const FRONT_IMAGE_URL = 'http://localhost:3000/uploads/cards/frente.png';
const BACK_URL = 'http://localhost:3000/uploads/cards/verso.png';
const DEFAULT_BACK_URL = 'http://localhost:3000/uploads/cards/verso-padrao.png';
const DEFAULT_BACKS_KEY = 'catalog.default_backs';

let adminId: string;
let adminToken: string;
let publishable: { categoryId: string; rarityId: string; languageId: string };

interface CardBody {
  data: {
    id: string;
    name: string;
    status: string;
    releaseYear: number | null;
    backImageUrl: string | null;
  };
}

interface ErrorBody {
  error: string;
  details?: { field: string; message: string }[];
}

interface DashboardBody {
  data: { kpis: { totalCards: number; newCardsThisWeek: number } };
}

function asAdmin() {
  const auth = { Authorization: `Bearer ${adminToken}` };
  return {
    get: (path: string) => request(app).get(`${BASE}${path}`).set(auth),
    post: (path: string, body: object = {}) =>
      request(app).post(`${BASE}${path}`).set(auth).send(body),
    patch: (path: string, body: object) =>
      request(app).patch(`${BASE}${path}`).set(auth).send(body),
  };
}

async function dashboardCardKpis() {
  const res = await request(app)
    .get('/api/v1/admin/dashboard')
    .set('Authorization', `Bearer ${adminToken}`);
  const { totalCards, newCardsThisWeek } = (res.body as DashboardBody).data.kpis;
  return { totalCards, newCardsThisWeek };
}

async function createDraft(fields: object = {}) {
  const res = await asAdmin().post('/cards', {
    status: 'DRAFT',
    name: `${MARKER} Charizard`,
    ...fields,
  });
  return (res.body as CardBody).data;
}

beforeAll(async () => {
  const admin = await prisma.user.create({
    data: { name: 'Admin Rascunho', email: `${MARKER}@cromocard.dev`, role: 'ADMIN' },
  });
  adminId = admin.id;
  adminToken = signAccessToken({ id: admin.id, role: 'ADMIN' });
  const rarity = await prisma.rarity.upsert({
    where: { name: 'Comum' },
    update: {},
    create: { name: 'Comum', sortOrder: 1 },
  });
  const language = await prisma.language.upsert({
    where: { code: 'pt-BR' },
    update: {},
    create: { name: 'Português', code: 'pt-BR' },
  });
  const franchise = await prisma.category.create({ data: { name: `${MARKER} franquia` } });
  publishable = { categoryId: franchise.id, rarityId: rarity.id, languageId: language.id };
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { adminId } });
  await prisma.card.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.album.deleteMany({ where: { title: { startsWith: MARKER } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: MARKER } } });
  await prisma.user.delete({ where: { id: adminId } });
});

describe('rascunho de carta (CCD106)', () => {
  it('CA1: salva o rascunho só com o nome, como DRAFT e com o ano', async () => {
    const res = await asAdmin().post('/cards', {
      status: 'DRAFT',
      name: `${MARKER} só nome`,
      releaseYear: 1999,
    });

    expect(res.status).toBe(201);
    expect((res.body as CardBody).data).toMatchObject({ status: 'DRAFT', releaseYear: 1999 });
  });

  it('CA2: o filtro de status lista só os rascunhos', async () => {
    const draft = await createDraft();

    const res = await asAdmin().get(`/cards?status=DRAFT&q=${MARKER}`);
    const items = (res.body as { data: { id: string; status: string }[] }).data;

    expect(items.map(({ id }) => id)).toContain(draft.id);
    expect(items.every(({ status }) => status === 'DRAFT')).toBe(true);
  });

  it('CA3: publica o rascunho completo e registra CARD_PUBLISHED', async () => {
    const draft = await createDraft({
      ...publishable,
      frontImageUrl: FRONT_IMAGE_URL,
      backImageUrl: BACK_URL,
    });

    const res = await asAdmin().post(`/cards/${draft.id}/publish`);
    const log = await prisma.auditLog.findFirst({
      where: { adminId, entityId: draft.id, action: 'CARD_PUBLISHED' },
    });

    expect(res.status).toBe(200);
    expect((res.body as CardBody).data).toMatchObject({
      status: 'ACTIVE',
      backImageUrl: BACK_URL,
    });
    expect(log).not.toBeNull();
  });

  it('CA4: publicar sem raridade responde 400 no campo e a carta continua DRAFT', async () => {
    const draft = await createDraft({
      ...publishable,
      rarityId: null,
      frontImageUrl: FRONT_IMAGE_URL,
    });

    const res = await asAdmin().post(`/cards/${draft.id}/publish`);
    const stored = await prisma.card.findUniqueOrThrow({ where: { id: draft.id } });

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).details).toEqual([
      { field: 'rarityId', message: 'Selecione a raridade.' },
    ]);
    expect(stored.status).toBe('DRAFT');
  });

  it('L12: publica numa chamada só com os campos do formulário', async () => {
    const draft = await createDraft({ ...publishable, rarityId: null });

    const res = await asAdmin().post(`/cards/${draft.id}/publish`, {
      rarityId: publishable.rarityId,
      frontImageUrl: FRONT_IMAGE_URL,
      releaseYear: 2001,
    });

    expect(res.status).toBe(200);
    expect((res.body as CardBody).data).toMatchObject({ status: 'ACTIVE', releaseYear: 2001 });
  });

  it('L12: publica sem corpo nenhum, só com o que o rascunho já tem', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });

    const res = await request(app)
      .post(`${BASE}/cards/${draft.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect((res.body as CardBody).data.status).toBe('ACTIVE');
  });

  it('CA13: publicação recusada não grava os campos enviados', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });

    const res = await asAdmin().post(`/cards/${draft.id}/publish`, {
      name: `${MARKER} Renomeado`,
      rarityId: null,
    });
    const stored = await prisma.card.findUniqueOrThrow({ where: { id: draft.id } });

    expect(res.status).toBe(400);
    expect(stored).toMatchObject({ name: draft.name, status: 'DRAFT' });
  });

  it('L10: publicar de novo responde 409 ALREADY_PUBLISHED', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });
    await asAdmin().post(`/cards/${draft.id}/publish`);

    const res = await asAdmin().post(`/cards/${draft.id}/publish`);

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error).toBe('ALREADY_PUBLISHED');
  });

  it('I2, CA13: se o log falhar, nada da publicação fica gravado e a carta continua DRAFT', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });
    const record = vi
      .spyOn(auditLogService, 'record')
      .mockRejectedValueOnce(new Error('falha ao gravar o log'));

    const res = await asAdmin().post(`/cards/${draft.id}/publish`, { releaseYear: 1998 });
    record.mockRestore();
    const stored = await prisma.card.findUniqueOrThrow({ where: { id: draft.id } });

    expect(res.status).toBe(500);
    expect(stored).toMatchObject({ status: 'DRAFT', releaseYear: null });
  });

  it('I2: o repository só publica rascunho não excluído e não mexe nas outras cartas', async () => {
    const repository = new PrismaCardsRepository(prisma);
    const active = await prisma.card.create({ data: { name: `${MARKER} já publicada` } });
    const deleted = await prisma.card.create({
      data: { name: `${MARKER} excluída`, status: 'DRAFT', deletedAt: new Date() },
    });
    const publish = (id: string) =>
      prisma.$transaction((tx) => repository.publish(id, { releaseYear: 1997 }, tx));

    const results = [await publish(active.id), await publish(deleted.id)];
    const stored = await prisma.card.findMany({
      where: { id: { in: [active.id, deleted.id] } },
      select: { status: true, releaseYear: true },
      orderBy: { status: 'asc' },
    });

    expect(results).toEqual([null, null]);
    expect(stored).toEqual([
      { status: 'DRAFT', releaseYear: null },
      { status: 'ACTIVE', releaseYear: null },
    ]);
  });

  it('I2: duas publicações ao mesmo tempo publicam uma vez só, com um CARD_PUBLISHED', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });

    const responses = await Promise.all(
      [1, 2].map(() => asAdmin().post(`/cards/${draft.id}/publish`)),
    );
    const logs = await prisma.auditLog.count({
      where: { entityId: draft.id, action: 'CARD_PUBLISHED' },
    });

    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(logs).toBe(1);
  });

  it('CA10: rascunho com a numeração já usada no álbum responde 409', async () => {
    const album = await prisma.album.create({ data: { title: `${MARKER} Base Set` } });
    await createDraft({ albumId: album.id, number: '004' });

    const res = await asAdmin().post('/cards', {
      status: 'DRAFT',
      name: `${MARKER} outra`,
      albumId: album.id,
      number: '004',
    });

    expect(res.status).toBe(409);
    expect(res.body as ErrorBody).toMatchObject({
      error: 'CARD_NUMBER_TAKEN',
      details: [{ field: 'number', message: 'A numeração 004 já existe neste álbum.' }],
    });
  });

  it('CA6: acha a duplicata pelo nome sem diferenciar maiúsculas e acentos, rascunhos inclusive', async () => {
    const album = await prisma.album.create({ data: { title: `${MARKER} Jungle` } });
    const draft = await createDraft({ name: `${MARKER} Pokémon Ação`, albumId: album.id });
    const query = new URLSearchParams({ name: `${MARKER} POKEMON acao`, albumId: album.id });

    const res = await asAdmin().get(`/cards/duplicates?${query.toString()}`);

    expect(res.status).toBe(200);
    expect((res.body as { data: { id: string; status: string }[] }).data).toEqual([
      expect.objectContaining({ id: draft.id, status: 'DRAFT' }),
    ]);
  });

  it('CA6: compara também ñ, å, ø e ý sem acento', async () => {
    const draft = await createDraft({ name: `${MARKER} Ñandú Åsø Ýr` });
    const query = new URLSearchParams({ name: `${MARKER} nandu aso yr` });

    const res = await asAdmin().get(`/cards/duplicates?${query.toString()}`);

    expect((res.body as { data: { id: string }[] }).data.map(({ id }) => id)).toEqual([draft.id]);
  });

  it('CA6: a carta em edição não é duplicata dela mesma', async () => {
    const draft = await createDraft({ name: `${MARKER} Zapdos` });
    const query = new URLSearchParams({ name: `${MARKER} Zapdos`, excludeId: draft.id });

    const res = await asAdmin().get(`/cards/duplicates?${query.toString()}`);

    expect((res.body as { data: unknown[] }).data).toEqual([]);
  });

  it('CA1, R3: o rascunho fica fora da busca de cartas, do perfil, do total do álbum e da contagem da franquia', async () => {
    const franchise = await prisma.category.create({ data: { name: `${MARKER} só rascunho` } });
    const album = await prisma.album.create({
      data: { title: `${MARKER} Fossil`, categoryId: franchise.id },
    });
    const draft = await createDraft({
      name: `${MARKER} Invisível`,
      albumId: album.id,
      categoryId: franchise.id,
    });
    const customer = {
      Authorization: `Bearer ${signAccessToken({ id: crypto.randomUUID(), role: 'CUSTOMER' })}`,
    };

    const search = await request(app)
      .get(`/api/v1/cards?q=${encodeURIComponent(`${MARKER} Invisível`)}`)
      .set(customer);
    const profile = await request(app).get(`/api/v1/cards/${draft.id}`);
    const categories = await asAdmin().get(`/categories?q=${encodeURIComponent(MARKER)}`);
    const counted = (categories.body as { data: { id: string; cardsCount: number }[] }).data;

    expect((search.body as { meta: { total: number } }).meta.total).toBe(0);
    expect(profile.status).toBe(404);
    expect((await prisma.album.findUniqueOrThrow({ where: { id: album.id } })).totalCards).toBe(0);
    expect(counted.find(({ id }) => id === franchise.id)?.cardsCount).toBe(0);
  });

  it('ADR-090: a contagem da franquia em cache exclui o rascunho e muda até 5 s depois de publicar', async () => {
    const franchise = await prisma.category.create({ data: { name: `${MARKER} em cache` } });
    const draft = await createDraft({
      ...publishable,
      categoryId: franchise.id,
      frontImageUrl: FRONT_IMAGE_URL,
    });
    const franchiseCount = async () => {
      const res = await asAdmin().get(`/categories?q=${encodeURIComponent(franchise.name)}`);
      const items = (res.body as { data: { id: string; cardsCount: number }[] }).data;
      return items.find(({ id }) => id === franchise.id)?.cardsCount;
    };

    const withDraft = await franchiseCount();
    await asAdmin().post(`/cards/${draft.id}/publish`);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + CARD_COUNTS_TTL_AFTER_WRITE_MS);
    const afterWindow = await franchiseCount().finally(() => vi.useRealTimers());

    expect(withDraft).toBe(0);
    expect(afterWindow).toBe(1);
  });

  it('R3: depois de publicado, o rascunho entra no total do álbum', async () => {
    const album = await prisma.album.create({ data: { title: `${MARKER} Rocket` } });
    const draft = await createDraft({
      ...publishable,
      albumId: album.id,
      number: '001',
      frontImageUrl: FRONT_IMAGE_URL,
    });

    await asAdmin().post(`/cards/${draft.id}/publish`);

    expect((await prisma.album.findUniqueOrThrow({ where: { id: album.id } })).totalCards).toBe(1);
  });

  it('B1: o Dashboard conta só as cartas publicadas, no total e nas novas da semana', async () => {
    const before = await dashboardCardKpis();
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });
    const withDraft = await dashboardCardKpis();

    await asAdmin().post(`/cards/${draft.id}/publish`);

    expect(withDraft).toEqual(before);
    expect(await dashboardCardKpis()).toEqual({
      totalCards: before.totalCards + 1,
      newCardsThisWeek: before.newCardsThisWeek + 1,
    });
  });

  it('CA8: CUSTOMER em publicar e em duplicatas responde 403; visitante, 401', async () => {
    const customer = {
      Authorization: `Bearer ${signAccessToken({ id: crypto.randomUUID(), role: 'CUSTOMER' })}`,
    };
    const id = crypto.randomUUID();

    const responses = await Promise.all([
      request(app).post(`${BASE}/cards/${id}/publish`).set(customer),
      request(app).get(`${BASE}/cards/duplicates?name=X`).set(customer),
      request(app).post(`${BASE}/cards/${id}/publish`),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([403, 403, 401]);
  });
});

describe('verso padrão gravado nas configurações (CCD106 R9)', () => {
  let originalBacks: { value: string; deletedAt: Date | null } | null;

  beforeAll(async () => {
    originalBacks = await prisma.globalSetting.findUnique({
      where: { key: DEFAULT_BACKS_KEY },
      select: { value: true, deletedAt: true },
    });
    const value = JSON.stringify({ [publishable.categoryId]: DEFAULT_BACK_URL });
    await prisma.globalSetting.upsert({
      where: { key: DEFAULT_BACKS_KEY },
      create: { key: DEFAULT_BACKS_KEY, value },
      update: { value, deletedAt: null },
    });
  });

  afterAll(async () => {
    if (!originalBacks) {
      await prisma.globalSetting.delete({ where: { key: DEFAULT_BACKS_KEY } });
      return;
    }
    await prisma.globalSetting.update({ where: { key: DEFAULT_BACKS_KEY }, data: originalBacks });
  });

  it('CA5: publicar sem verso grava o verso padrão da franquia', async () => {
    const draft = await createDraft({ ...publishable, frontImageUrl: FRONT_IMAGE_URL });

    const res = await asAdmin().post(`/cards/${draft.id}/publish`);

    expect((res.body as CardBody).data.backImageUrl).toBe(DEFAULT_BACK_URL);
  });

  it('B3: editar a carta publicada apagando o verso grava o verso padrão de novo', async () => {
    const created = await asAdmin().post('/cards', {
      ...publishable,
      name: `${MARKER} com verso próprio`,
      frontImageUrl: FRONT_IMAGE_URL,
      backImageUrl: BACK_URL,
    });
    const { id } = (created.body as CardBody).data;

    const res = await asAdmin().patch(`/cards/${id}`, { backImageUrl: null });

    expect(res.status).toBe(200);
    expect((res.body as CardBody).data.backImageUrl).toBe(DEFAULT_BACK_URL);
  });
});
