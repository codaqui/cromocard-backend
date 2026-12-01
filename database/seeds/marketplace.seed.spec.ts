import { describe, expect, it } from 'vitest';

import type { PrismaClient } from '@/generated/prisma/client';
import type { StorageProvider } from '@/providers/storage/storage.provider';

import { seedMarketplace, shippingServiceOf, uploadListingPhotos } from './marketplace.seed';
import { SeedNamespace, seedId } from './seed-id';
import { userIdOf } from './users.seed';

type Row = { id: string } & Record<string, unknown>;

interface UpsertArgs {
  where: { id: string };
  create: Row;
  update: Row;
}

interface RetireArgs {
  where: { id: { in: string[] }; deletedAt: null };
  data: { deletedAt: Date };
}

const LEGACY_STUDIO_ID = seedId(SeedNamespace.legacyProfileAddresses, 'ana-studio-campinas');

function memoryDatabase() {
  const tables = new Map<string, Map<string, Row>>();
  const tableOf = (name: string) => {
    const table = tables.get(name) ?? new Map<string, Row>();
    tables.set(name, table);
    return table;
  };
  const upsertInto = (name: string) => ({
    upsert: ({ where, create, update }: UpsertArgs) => {
      const table = tableOf(name);
      table.set(where.id, { ...(table.get(where.id) ? update : create) });
      return Promise.resolve();
    },
  });
  const retire = ({ where, data }: RetireArgs) => {
    const rows = [...tableOf('address').values()].filter(
      (row) => where.id.in.includes(row.id) && row.deletedAt === null,
    );
    rows.forEach((row) => Object.assign(row, data));
    return Promise.resolve({ count: rows.length });
  };
  const names = ['listing', 'listingPhoto', 'order', 'payment', 'priceHistory', 'groupMessage'];
  const prisma = {
    address: { ...upsertInto('address'), updateMany: retire },
    ...Object.fromEntries(names.map((name) => [name, upsertInto(name)])),
  } as unknown as PrismaClient;
  return { prisma, tableOf };
}

const anaAddresses = (rows: Map<string, Row>) =>
  [...rows.values()].filter(({ userId }) => userId === userIdOf('ana'));

describe('seedMarketplace', () => {
  it('dá à Ana o "Casa" principal e o "Studio Campinas" secundário, com complemento', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    expect(anaAddresses(tableOf('address'))).toEqual([
      expect.objectContaining({ label: 'Casa', isPrimary: true, city: 'São Paulo' }),
      expect.objectContaining({
        label: 'Studio Campinas',
        isPrimary: false,
        complement: 'Sala 12',
      }),
    ]);
  });

  it('marca como excluído o "Studio Campinas" antigo, gravado com o id do seed do perfil', async () => {
    const { prisma, tableOf } = memoryDatabase();
    tableOf('address').set(LEGACY_STUDIO_ID, { id: LEGACY_STUDIO_ID, deletedAt: null });

    await seedMarketplace(prisma);

    expect(tableOf('address').get(LEGACY_STUDIO_ID)?.deletedAt).toBeInstanceOf(Date);
  });

  it('grava anúncios, pedidos com pagamento, histórico de preço e anúncios compartilhados', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const orders = [...tableOf('order').values()];
    const payments = [...tableOf('payment').values()];
    expect(tableOf('listing').size).toBeGreaterThan(0);
    expect(payments.map(({ orderId }) => orderId)).toEqual(orders.map(({ id }) => id));
    expect(payments.map(({ value }) => String(value))).toEqual(
      orders.map(({ totalAmount }) => String(totalAmount)),
    );
    expect(tableOf('priceHistory').size).toBeGreaterThan(0);
    expect(tableOf('groupMessage').size).toBeGreaterThan(0);
  });

  it('CCD001: vende pelo menos 4 cartas nos últimos 30 dias, somando a quantidade, e uma há 40 dias', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const completed = [...tableOf('order').values()].filter(({ status }) => status === 'COMPLETED');
    const daysSince = (date: unknown) => (Date.now() - (date as Date).getTime()) / 86_400_000;
    const recent = completed.filter(({ releasedAt }) => daysSince(releasedAt) < 30);
    expect(new Set(recent.map(({ listingId }) => listingId)).size).toBeGreaterThanOrEqual(4);
    expect(completed.some(({ releasedAt }) => daysSince(releasedAt) >= 40)).toBe(true);
    expect(recent.some(({ quantity }) => Number(quantity) > 1)).toBe(true);
  });

  it('CCD077: dá à Ana pedidos nos seis status, com as datas das etapas, o rastreio e os dois cancelamentos', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const anaOrders = [...tableOf('order').values()].filter(
      ({ buyerId }) => buyerId === userIdOf('ana'),
    );
    const byStatus = (status: string) => anaOrders.filter((order) => order.status === status);
    expect(new Set(anaOrders.map(({ status }) => status))).toEqual(
      new Set(['AWAITING_PAYMENT', 'PAID', 'SHIPPED', 'DELIVERED', 'COMPLETED', 'CANCELED']),
    );
    expect(byStatus('AWAITING_PAYMENT')[0]).toMatchObject({ paidAt: null, trackingCode: null });
    const [shipped] = byStatus('SHIPPED');
    expect(shipped).toMatchObject({ shippingMethod: 'Jadlog .Package', deliveredAt: null });
    expect(shipped?.paidAt).toBeInstanceOf(Date);
    expect(shipped?.shippedAt).toBeInstanceOf(Date);
    expect(String(shipped?.trackingUrl)).toContain('JD0123456789');
    expect(byStatus('COMPLETED')[0]?.releasedAt).toBeInstanceOf(Date);
    expect(byStatus('CANCELED').map(({ cancelReason }) => cancelReason)).toEqual(
      expect.arrayContaining(['pagamento não concluído', 'Vendedor não enviou a carta no prazo.']),
    );
  });

  it('CCD109: dá à Elisa vendas em todos os status, um pago atrasado, um da Jadlog e um de 40 dias', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const sales = [...tableOf('order').values()].filter(
      ({ sellerId }) => sellerId === userIdOf('elisa'),
    );
    const paid = sales.filter(({ status }) => status === 'PAID');
    const hoursSincePayment = (order: Row) =>
      (Date.now() - (order.paidAt as Date).getTime()) / 3_600_000;
    expect(new Set(sales.map(({ status }) => status))).toEqual(
      new Set(['AWAITING_PAYMENT', 'PAID', 'SHIPPED', 'DELIVERED', 'COMPLETED', 'CANCELED']),
    );
    expect(paid.some((order) => hoursSincePayment(order) > 48)).toBe(true);
    expect(paid.find(({ shippingMethod }) => shippingMethod === 'Jadlog .Package')).toMatchObject({
      shippingService: '3',
      shippingLabelId: null,
    });
    expect(
      sales
        .filter(({ status }) => status === 'SHIPPED')
        .map(({ shippingLabelId }) => shippingLabelId),
    ).toContain('seed-label-elisa-enviado');
    expect(
      sales.some(({ createdAt }) => (createdAt as Date) < new Date(Date.now() - 40 * 86_400_000)),
    ).toBe(true);
  });

  it('CCD109: o serviço do frete segue o nome exibido, e um nome desconhecido fica sem serviço', () => {
    expect(shippingServiceOf('Correios SEDEX')).toBe('2');
    expect(shippingServiceOf('Correios PAC')).toBe('1');
    expect(shippingServiceOf('Azul Cargo Expresso')).toBeNull();
  });

  it('CCD077: só o pagamento reembolsado tem data de reembolso, e só o aprovado ou reembolsado tem data de pagamento', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const payments = [...tableOf('payment').values()];
    payments.forEach(({ status, paidAt, refundedAt }) => {
      expect(paidAt instanceof Date).toBe(status === 'APPROVED' || status === 'REFUNDED');
      expect(refundedAt instanceof Date).toBe(status === 'REFUNDED');
    });
  });

  it('envia as fotos de exemplo ao storage e dá a cada anúncio só as fotos que ele pede', async () => {
    const keys: string[] = [];
    const storage = {
      upload: ({ key }: { key: string }) => {
        keys.push(key);
        return Promise.resolve({ url: `https://cdn/${key}` });
      },
    } as unknown as StorageProvider;
    const { prisma, tableOf } = memoryDatabase();

    const urls = await uploadListingPhotos(storage);
    await seedMarketplace(prisma, urls);

    expect(keys).toEqual(['listings/seed-listing-front.png', 'listings/seed-listing-back.png']);
    const photos = [...tableOf('listingPhoto').values()];
    const charizard = photos.filter(
      ({ listingId }) => listingId === seedId(SeedNamespace.listings, 'elisa-charizard'),
    );
    expect(charizard.map(({ url }) => url)).toEqual(urls);
    expect(photos.length).toBeGreaterThan(charizard.length);
  });

  it('é idempotente: rodar de novo não cria linha nova', async () => {
    const { prisma, tableOf } = memoryDatabase();
    const sizes = () => ['address', 'listing', 'order'].map((name) => tableOf(name).size);

    await seedMarketplace(prisma);
    const first = sizes();
    await seedMarketplace(prisma);

    expect(sizes()).toEqual(first);
  });

  it('dá endereço principal a todo vendedor com anúncio, para o frete ter CEP de origem (L10)', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const sellers = new Set([...tableOf('listing').values()].map(({ sellerId }) => sellerId));
    const withPrimary = new Set(
      [...tableOf('address').values()]
        .filter(({ isPrimary, deletedAt }) => isPrimary && !deletedAt)
        .map(({ userId }) => userId),
    );
    expect([...sellers].filter((seller) => !withPrimary.has(seller))).toEqual([]);
  });

  it('tem um anúncio da Messi esgotado, ainda ativo (R16)', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const soldOut = tableOf('listing').get(seedId(SeedNamespace.listings, 'fabio-messi'));
    expect(soldOut).toMatchObject({ status: 'ACTIVE', availableQuantity: 0 });
  });

  it('CCD078 CA1: tem 20 anúncios ativos com estoque, além do pausado e do encerrado', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const listings = [...tableOf('listing').values()];
    const available = listings.filter(
      ({ status, availableQuantity }) => status === 'ACTIVE' && Number(availableQuantity) > 0,
    );
    expect(available).toHaveLength(20);
    expect(listings.map(({ status }) => status)).toEqual(
      expect.arrayContaining(['PAUSED', 'CLOSED']),
    );
  });

  it('CCD093: as vendas recentes da Elisa ordenam diferente por faturamento e por unidades', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const listings = tableOf('listing');
    const recent = [...tableOf('order').values()].filter(
      ({ sellerId, status, paidAt }) =>
        sellerId === userIdOf('elisa') &&
        ['PAID', 'SHIPPED', 'DELIVERED', 'COMPLETED'].includes(status as string) &&
        Date.now() - (paidAt as Date).getTime() < 20 * 24 * 60 * 60 * 1000,
    );
    const totals = new Map<string, { units: number; revenue: number }>();
    for (const { listingId, quantity, itemsAmount } of recent) {
      const card = listings.get(listingId as string)?.cardId as string;
      const total = totals.get(card) ?? { units: 0, revenue: 0 };
      totals.set(card, {
        units: total.units + (quantity as number),
        revenue: total.revenue + Number(itemsAmount),
      });
    }
    const orderBy = (key: 'units' | 'revenue') =>
      [...totals.entries()].sort(([, a], [, b]) => b[key] - a[key]).map(([card]) => card);

    expect(totals.size).toBeGreaterThanOrEqual(3);
    expect(orderBy('units')).not.toEqual(orderBy('revenue'));
  });

  it('CCD085: dá à Elisa anúncio ativo, pausado, esgotado e um ativo com pedido aguardando pagamento (R12, R17)', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const elisaListings = [...tableOf('listing').values()].filter(
      ({ sellerId }) => sellerId === userIdOf('elisa'),
    );
    const stateOf = ({ status, availableQuantity }: Row) =>
      status === 'ACTIVE' && availableQuantity === 0 ? 'SOLD_OUT' : status;
    expect(new Set(elisaListings.map(stateOf))).toEqual(new Set(['ACTIVE', 'PAUSED', 'SOLD_OUT']));
    const pending = [...tableOf('order').values()].find(
      ({ status, listingId }) =>
        status === 'AWAITING_PAYMENT' &&
        elisaListings.some(
          ({ id, status: listingStatus }) => id === listingId && listingStatus === 'ACTIVE',
        ),
    );
    expect(pending).toBeDefined();
  });

  it('CCD092: a Elisa tem um pedido liberado e pedidos pagos ainda a liberar', async () => {
    const { prisma, tableOf } = memoryDatabase();

    await seedMarketplace(prisma);

    const orders = [...tableOf('order').values()].filter(
      ({ sellerId }) => sellerId === userIdOf('elisa'),
    );
    expect(orders.some(({ status, releasedAt }) => status === 'COMPLETED' && releasedAt)).toBe(
      true,
    );
    expect(
      orders.some(
        ({ status, releasedAt }) =>
          ['PAID', 'SHIPPED', 'DELIVERED'].includes(status as string) && !releasedAt,
      ),
    ).toBe(true);
  });
});
