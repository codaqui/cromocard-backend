import { describe, expect, it } from 'vitest';

import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';
import { OrderStatus } from '@/generated/prisma/enums';

import {
  adminOrder,
  hoursAgo,
  InMemoryAdminOrders,
  NOW,
  RELEASE_DAYS,
  type StoredAdminOrder,
} from './admin-orders.doubles';
import { AdminOrdersService } from './admin-orders.service';
import { listAdminOrdersQuerySchema } from './admin-orders.validator';

const DAY_IN_HOURS = 24;
const idOf = (code: number) => `0193a000-0000-7000-8000-${String(code).padStart(12, '0')}`;
const person = (id: string, name: string, username: string | null) => ({
  id,
  name,
  username,
  email: `${id}@cromocard.dev`,
});
const ana = person('0193a000-0000-7000-8000-00000000a0a0', 'Ana Beatriz Lima', 'ana_coleciona');
const bruno = person('0193a000-0000-7000-8000-00000000b0b0', 'Bruno Costa', null);

type OrderSpec = Partial<StoredAdminOrder> & { createdHoursAgo: number };

function order(code: number, status: OrderStatus, { createdHoursAgo, ...extra }: OrderSpec) {
  return adminOrder({
    id: idOf(code),
    code,
    status,
    createdAt: hoursAgo(createdHoursAgo),
    ...extra,
  });
}

function seededOrders(): StoredAdminOrder[] {
  return [
    order(1, OrderStatus.AWAITING_PAYMENT, { createdHoursAgo: 1 }),
    order(2, OrderStatus.PAID, {
      createdHoursAgo: 74,
      buyer: ana,
      shippingLabelId: null,
      paidAt: hoursAgo(74),
    }),
    order(3, OrderStatus.SHIPPED, { createdHoursAgo: 50 }),
    order(4, OrderStatus.DELIVERED, { createdHoursAgo: 90 }),
    order(5, OrderStatus.DELIVERED, {
      createdHoursAgo: 100,
      problemReportedAt: hoursAgo(5),
      buyer: bruno,
    }),
    order(6, OrderStatus.COMPLETED, { createdHoursAgo: 300 }),
    order(7, OrderStatus.CANCELED, { createdHoursAgo: 200 }),
    order(8, OrderStatus.COMPLETED, { createdHoursAgo: 400 }),
    order(9, OrderStatus.PAID, {
      createdHoursAgo: 20,
      seller: { ...adminOrder().seller, username: 'fabio_cards' },
    }),
    order(10, OrderStatus.DELIVERED, { createdHoursAgo: 30 }),
    order(11, OrderStatus.COMPLETED, { createdHoursAgo: 40 * DAY_IN_HOURS }),
    order(12, OrderStatus.SHIPPED, { createdHoursAgo: 60, deletedAt: hoursAgo(1) }),
  ];
}

function serviceWith(orders: StoredAdminOrder[] = seededOrders(), releaseDays = RELEASE_DAYS) {
  const repository = new InMemoryAdminOrders(orders);
  const service = new AdminOrdersService({ repository, releaseDays, now: () => NOW });
  return { service, repository };
}

const query = (raw: Record<string, string> = {}) => listAdminOrdersQuerySchema.parse(raw);
const codesOf = (items: { code: number }[]) => items.map(({ code }) => code);

describe('AdminOrdersService.summary (CCD111, R3)', () => {
  it('CA1: devolve os 4 totais em reais, com a quantidade de cada um', async () => {
    const { service, repository } = serviceWith([]);
    repository.totals = {
      custody: { cents: 1_842_000, orders: 23 },
      toReleaseIn7Days: { cents: 618_000, orders: 9 },
      releasedThisMonth: { cents: 4_125_005, orders: 38 },
      pendingTransfers: 1,
    };

    expect(await service.summary()).toEqual({
      custody: { amount: '18420.00', orders: 23 },
      toReleaseIn7Days: { amount: '6180.00', orders: 9 },
      releasedThisMonth: { amount: '41250.05', orders: 38 },
      pendingTransfers: { orders: 1 },
    });
  });

  it('R3: "A liberar em 7 dias" pega a entrega até 7 dias antes do prazo, e o mês começa no fuso de Brasília', async () => {
    const { service, repository } = serviceWith([]);

    await service.summary();

    expect(repository.windows).toEqual([
      { deliveredBy: NOW, monthStart: new Date('2026-11-01T03:00:00Z') },
    ]);
  });

  it('R3: com a liberação na hora (0 dias, homologação), a janela vai até 7 dias à frente', async () => {
    const { service, repository } = serviceWith([], 0);

    await service.summary();

    expect(repository.windows[0]?.deliveredBy).toEqual(hoursAgo(-7 * DAY_IN_HOURS));
  });
});

describe('AdminOrdersService.list (CCD111, R4, R6, R15)', () => {
  it('CA1: lista os pedidos dos últimos 30 dias, do mais recente ao mais antigo, 8 por página', async () => {
    const { service } = serviceWith();

    const { items, meta } = await service.list(query());

    expect(codesOf(items)).toEqual([1, 9, 10, 3, 2, 4, 5, 7]);
    expect(meta).toMatchObject({ page: 1, pageSize: 8, total: 10, totalPages: 2 });
    expect(items[4]).toMatchObject({ late: true, statusDetail: { kind: 'NO_LABEL_FOR', days: 3 } });
  });

  it('CA1: a segunda página traz o restante', async () => {
    const { service } = serviceWith();

    const { items } = await service.list(query({ page: '2' }));

    expect(codesOf(items)).toEqual([6, 8]);
  });

  it('CA1: conta cada aba no período, sem o pedido excluído', async () => {
    const { service } = serviceWith();

    const { meta } = await service.list(query());

    expect(meta.counts).toEqual({
      ALL: 10,
      AWAITING_PAYMENT: 1,
      PAID: 2,
      SHIPPED: 1,
      DELIVERED: 3,
      COMPLETED: 2,
      CANCELED: 1,
      PROBLEM_REPORTED: 1,
    });
  });

  it('CA20: o pedido de 40 dias fica fora de 30 dias e entra em 90 dias e em "Todos"', async () => {
    const { service } = serviceWith();

    const in30 = await service.list(query({ tab: 'COMPLETED' }));
    const in90 = await service.list(query({ tab: 'COMPLETED', period: '90' }));
    const all = await service.list(query({ tab: 'COMPLETED', period: 'all' }));
    const in7 = await service.list(query({ tab: 'COMPLETED', period: '7' }));

    expect(codesOf(in30.items)).toEqual([6, 8]);
    expect(codesOf(in90.items)).toEqual([6, 8, 11]);
    expect(codesOf(all.items)).toEqual([6, 8, 11]);
    expect(in90.meta.counts.ALL).toBe(in30.meta.counts.ALL + 1);
    expect(codesOf(in7.items)).toEqual([]);
  });

  it('CA2: a aba Entregue mostra só os entregues', async () => {
    const { service } = serviceWith();

    const { items, meta } = await service.list(query({ tab: 'DELIVERED' }));

    expect(codesOf(items)).toEqual([10, 4, 5]);
    expect(meta.total).toBe(3);
  });

  it('CA2: a busca pelo nome de usuário do vendedor mostra só os pedidos dele', async () => {
    const { service } = serviceWith();

    const { items, meta } = await service.list(query({ q: 'FABIO_cards' }));

    expect(codesOf(items)).toEqual([9]);
    expect(meta.counts).toMatchObject({ ALL: 1, PAID: 1, DELIVERED: 0 });
  });

  it('CA2: a busca pelo nome do comprador em minúsculas acha o pedido, mesmo sem nome de usuário', async () => {
    const { service } = serviceWith();

    expect(codesOf((await service.list(query({ q: 'ana beatriz' }))).items)).toEqual([2]);
    expect(codesOf((await service.list(query({ q: 'bruno' }))).items)).toEqual([5]);
  });

  it.each(['#PED-00010', 'PED-00010', '10'])(
    'CA2: a busca pelo número "%s" mostra só o pedido 10',
    async (q) => {
      const { service } = serviceWith();

      expect(codesOf((await service.list(query({ q }))).items)).toEqual([10]);
    },
  );

  it('CA9: "PED-99999" não acha pedido nenhum', async () => {
    const { service } = serviceWith();

    const { items, meta } = await service.list(query({ q: 'PED-99999' }));

    expect(items).toEqual([]);
    expect(meta).toMatchObject({ total: 0, totalPages: 0, counts: { ALL: 0 } });
  });

  it('CA22: a aba Problema relatado mostra só o pedido com o relato', async () => {
    const { service } = serviceWith();

    const { items, meta } = await service.list(query({ tab: 'PROBLEM_REPORTED' }));

    expect(codesOf(items)).toEqual([5]);
    expect(items[0]).toMatchObject({ problemReported: true, statusDetail: null });
    expect(meta.total).toBe(1);
  });
});

describe('AdminOrdersService.findDetail (CCD111, R7)', () => {
  it('CA3: devolve o detalhe do pedido', async () => {
    const { service } = serviceWith();

    const detail = await service.findDetail(idOf(4));

    expect(detail).toMatchObject({ code: 4, releaseDays: 7, payment: { platformFee: '87.50' } });
  });

  it.each([
    ['inexistente', idOf(99)],
    ['excluído', idOf(12)],
  ])('responde ORDER_NOT_FOUND ao pedido %s', async (_case, id) => {
    const { service } = serviceWith();

    await expect(service.findDetail(id)).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
