import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import type { ListingStatus, OrderStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

import { createOwnListingPhotoPolicy } from './listing-photos';
import type {
  OwnedListingKey,
  SellerListingActionsRepository,
  SellerListingDetailRecord,
} from './seller-listing-actions.repository';
import { SellerListingActionsService } from './seller-listing-actions.service';
import { updateListingSchema, type UpdateListingInput } from './seller-listings.validator';

const SELLER_ID = '0190a000-0000-7000-8000-000000000001';
const OTHER_SELLER_ID = '0190a000-0000-7000-8000-000000000002';
const LISTING_ID = '0190a000-0000-7000-8000-000000000009';
const CONDITION_ID = '0190a000-0000-7000-8000-000000000003';
const STORAGE_URL = `http://storage.test/uploads/listings/${SELLER_ID}/`;
const SEED_PHOTO = 'http://storage.test/uploads/listings/seed-listing-front.png';
const KEY: OwnedListingKey = { listingId: LISTING_ID, sellerId: SELLER_ID };
const TX = { tx: true } as unknown as Transaction;

interface State {
  listing: SellerListingDetailRecord | null;
  orders: OrderStatus[];
  ready: boolean;
  conditionActive: boolean;
}

const listingWith = (
  overrides: Partial<SellerListingDetailRecord> = {},
): SellerListingDetailRecord => ({
  id: LISTING_ID,
  status: 'ACTIVE',
  price: new Prisma.Decimal('1850.00'),
  availableQuantity: 2,
  description: 'Carta perfeita',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  updatedAt: new Date('2026-11-20T09:42:00Z'),
  card: { id: 'c1', name: 'Charizard VMAX', frontImageUrl: null, album: { title: 'Shining' } },
  condition: { id: CONDITION_ID, name: 'Mint' },
  photos: [{ url: SEED_PHOTO, sortOrder: 0 }],
  ...overrides,
});

function applyEdit(current: SellerListingDetailRecord, input: UpdateListingInput) {
  const { photoUrls, price, ...fields } = input;
  const photos = photoUrls?.map((url, sortOrder) => ({ url, sortOrder }));
  return listingWith({
    ...current,
    ...fields,
    price: new Prisma.Decimal(price),
    ...(photos && { photos }),
  });
}

function fakeRepository(state: State) {
  const owned = ({ listingId, sellerId }: OwnedListingKey) =>
    Promise.resolve(
      state.listing?.id === listingId && sellerId === SELLER_ID ? state.listing : null,
    );
  const update = vi.fn((_id: string, input: UpdateListingInput) => {
    state.listing = applyEdit(listingWith(state.listing ?? {}), input);
    return Promise.resolve(state.listing);
  });
  const softDelete = vi.fn(() => {
    state.listing = null;
    return Promise.resolve();
  });
  const repository: SellerListingActionsRepository = {
    findOwned: owned,
    lockOwned: owned,
    countOrders: (_id: string, statuses: OrderStatus[]) =>
      Promise.resolve(state.orders.filter((status) => statuses.includes(status)).length),
    update,
    setStatus: (_id: string, status: ListingStatus) => {
      state.listing = listingWith({ ...state.listing, status });
      return Promise.resolve(state.listing);
    },
    softDelete,
  };
  return { repository, update, softDelete };
}

function setup(initial: Partial<State> = {}) {
  const state: State = {
    listing: listingWith(),
    orders: [],
    ready: true,
    conditionActive: true,
    ...initial,
  };
  const { repository, update, softDelete } = fakeRepository(state);
  const service = new SellerListingActionsService({
    repository,
    conditions: { lockActiveCondition: () => Promise.resolve(state.conditionActive) },
    sellerAccounts: { isReady: () => Promise.resolve(state.ready) },
    isOwnListingPhoto: createOwnListingPhotoPolicy((key) => `http://storage.test/uploads/${key}`),
    runInTransaction: (work) => work(TX),
  });
  return { service, update, softDelete, state };
}

const editInput = (overrides: Record<string, unknown> = {}) =>
  updateListingSchema.parse({
    conditionId: CONDITION_ID,
    price: '1790.00',
    availableQuantity: 2,
    ...overrides,
  });

describe('SellerListingActionsService — getDetail', () => {
  it('R3: devolve os dados atuais com a taxa, o líquido, as fotos e a última edição', async () => {
    const { service } = setup();

    await expect(service.getDetail(KEY)).resolves.toMatchObject({
      price: '1850.00',
      platformFee: '92.50',
      netAmount: '1757.50',
      description: 'Carta perfeita',
      updatedAt: new Date('2026-11-20T09:42:00Z'),
      photos: [{ url: SEED_PHOTO, sortOrder: 0 }],
      soldOut: false,
    });
  });

  it('CA11: o anúncio de outro vendedor responde LISTING_NOT_FOUND', async () => {
    const { service } = setup();

    await expect(
      service.getDetail({ listingId: LISTING_ID, sellerId: OTHER_SELLER_ID }),
    ).rejects.toMatchObject({ code: 'LISTING_NOT_FOUND', statusCode: 404 });
  });

  it('R1: o anúncio excluído responde LISTING_NOT_FOUND', async () => {
    const { service } = setup({ listing: null });

    await expect(service.getDetail(KEY)).rejects.toMatchObject({ code: 'LISTING_NOT_FOUND' });
  });
});

describe('SellerListingActionsService — update', () => {
  it('CA2: grava o preço novo e devolve a taxa de R$ 89,50 e o líquido de R$ 1.700,50', async () => {
    const { service } = setup();

    await expect(service.update(KEY, editInput())).resolves.toMatchObject({
      price: '1790.00',
      platformFee: '89.50',
      netAmount: '1700.50',
    });
  });

  it('CA21: troca a foto do verso e mantém a atual que voltou no corpo', async () => {
    const { service } = setup();
    const photoUrls = [SEED_PHOTO, `${STORAGE_URL}verso-novo.png`];

    const detail = await service.update(KEY, editInput({ photoUrls }));

    expect(detail.photos.map(({ url }) => url)).toEqual(photoUrls);
  });

  it('R18: recusa foto que não é do vendedor nem do anúncio', async () => {
    const { service, update } = setup();
    const photoUrls = [`http://storage.test/uploads/listings/${OTHER_SELLER_ID}/x.png`];

    await expect(service.update(KEY, editInput({ photoUrls }))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('R15: não edita anúncio encerrado', async () => {
    const { service } = setup({ listing: listingWith({ status: 'CLOSED' }) });

    await expect(service.update(KEY, editInput())).rejects.toMatchObject({
      code: 'INVALID_LISTING_STATUS',
      statusCode: 422,
    });
  });

  it('recusa condição excluída do catálogo', async () => {
    const { service } = setup({ conditionActive: false });

    await expect(service.update(KEY, editInput())).rejects.toMatchObject({
      code: 'CARD_CONDITION_NOT_FOUND',
    });
  });

  it('CA20: repor o estoque de um anúncio esgotado tira o selo de esgotado', async () => {
    const { service } = setup({ listing: listingWith({ availableQuantity: 0 }) });

    await expect(service.update(KEY, editInput({ availableQuantity: 3 }))).resolves.toMatchObject({
      availableQuantity: 3,
      soldOut: false,
    });
  });

  it('CA3: o schema recusa preço zero com a mensagem da criação', () => {
    const result = updateListingSchema.safeParse({
      conditionId: CONDITION_ID,
      price: '0',
      availableQuantity: 1,
    });

    expect(result.error?.issues[0]?.message).toBe(
      'Por favor, insira um valor válido maior que zero',
    );
  });

  it('R18: sem photoUrls no corpo, as fotos não mudam', () => {
    expect(editInput().photoUrls).toBeUndefined();
  });

  it('R4: apagar a descrição grava a descrição vazia', async () => {
    const { service } = setup();

    const detail = await service.update(KEY, editInput({ description: '   ' }));

    expect(detail.description).toBeNull();
  });

  it('R4: sem description no corpo, a descrição não muda', () => {
    expect(editInput().description).toBeUndefined();
  });
});

describe('SellerListingActionsService — remove', () => {
  it('CA4: exclui o anúncio pausado sem pedido em andamento', async () => {
    const { service, softDelete, state } = setup({
      listing: listingWith({ status: 'PAUSED' }),
    });

    await service.remove(KEY);

    expect(softDelete).toHaveBeenCalledWith(LISTING_ID, TX);
    expect(state.listing).toBeNull();
  });

  it.each<OrderStatus>(['AWAITING_PAYMENT', 'PAID', 'SHIPPED', 'DELIVERED'])(
    'CA19: pedido %s bloqueia a exclusão com LISTING_HAS_OPEN_ORDERS',
    async (status) => {
      const { service, softDelete } = setup({ orders: [status] });

      await expect(service.remove(KEY)).rejects.toMatchObject({
        code: 'LISTING_HAS_OPEN_ORDERS',
        statusCode: 422,
      });
      expect(softDelete).not.toHaveBeenCalled();
    },
  );

  it('R8: pedidos concluídos ou cancelados não bloqueiam a exclusão', async () => {
    const { service, softDelete } = setup({ orders: ['COMPLETED', 'CANCELED'] });

    await service.remove(KEY);

    expect(softDelete).toHaveBeenCalled();
  });
});

describe('SellerListingActionsService — pause', () => {
  it('CA6: pausa o anúncio ativo', async () => {
    const { service } = setup();

    await expect(service.pause(KEY)).resolves.toMatchObject({ status: 'PAUSED' });
  });

  it('CA7: pedido aguardando pagamento bloqueia a pausa com LISTING_HAS_PENDING_ORDER', async () => {
    const { service, state } = setup({ orders: ['AWAITING_PAYMENT'] });

    await expect(service.pause(KEY)).rejects.toMatchObject({
      code: 'LISTING_HAS_PENDING_ORDER',
      statusCode: 422,
    });
    expect(state.listing?.status).toBe('ACTIVE');
  });

  it('R12: pedido pago não bloqueia a pausa', async () => {
    const { service } = setup({ orders: ['PAID'] });

    await expect(service.pause(KEY)).resolves.toMatchObject({ status: 'PAUSED' });
  });

  it('CA10: pausar anúncio pausado responde INVALID_LISTING_STATUS', async () => {
    const { service } = setup({ listing: listingWith({ status: 'PAUSED' }) });

    await expect(service.pause(KEY)).rejects.toMatchObject({ code: 'INVALID_LISTING_STATUS' });
  });
});

describe('SellerListingActionsService — reactivate', () => {
  it('CA8: reativa o anúncio pausado', async () => {
    const { service } = setup({ listing: listingWith({ status: 'PAUSED' }) });

    await expect(service.reactivate(KEY)).resolves.toMatchObject({ status: 'ACTIVE' });
  });

  it('CA23: reativa sem estoque e o anúncio fica esgotado', async () => {
    const { service } = setup({ listing: listingWith({ status: 'PAUSED', availableQuantity: 0 }) });

    await expect(service.reactivate(KEY)).resolves.toMatchObject({
      status: 'ACTIVE',
      soldOut: true,
    });
  });

  it('CA9: conta Stripe fora de READY recusa com STRIPE_ACCOUNT_NOT_READY e o texto da L11', async () => {
    const { service, state } = setup({ listing: listingWith({ status: 'PAUSED' }), ready: false });

    await expect(service.reactivate(KEY)).rejects.toMatchObject({
      code: 'STRIPE_ACCOUNT_NOT_READY',
      message: 'Não foi possível reativar: sua conta está com restrição',
    });
    expect(state.listing?.status).toBe('PAUSED');
  });

  it('R14: confere a conta antes de travar o anúncio, sem prender outra conexão', async () => {
    const calls: string[] = [];
    const { repository } = fakeRepository({
      listing: listingWith({ status: 'PAUSED' }),
      orders: [],
      ready: true,
      conditionActive: true,
    });
    const service = new SellerListingActionsService({
      repository,
      conditions: { lockActiveCondition: () => Promise.resolve(true) },
      sellerAccounts: { isReady: () => (calls.push('isReady'), Promise.resolve(true)) },
      isOwnListingPhoto: () => true,
      runInTransaction: (work) => (calls.push('transaction'), work(TX)),
    });

    await service.reactivate(KEY);

    expect(calls).toEqual(['isReady', 'transaction']);
  });

  it('R1: conta fora de READY e anúncio de outro vendedor ainda responde LISTING_NOT_FOUND', async () => {
    const { service } = setup({ ready: false });

    await expect(service.reactivate({ ...KEY, sellerId: OTHER_SELLER_ID })).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
    });
  });

  it('CA10: reativar anúncio ativo responde INVALID_LISTING_STATUS', async () => {
    const { service } = setup();

    await expect(service.reactivate(KEY)).rejects.toMatchObject({
      code: 'INVALID_LISTING_STATUS',
    });
  });

  it('CA11: reativar anúncio de outro vendedor responde LISTING_NOT_FOUND', async () => {
    const { service } = setup({ listing: listingWith({ status: 'PAUSED' }) });

    await expect(
      service.reactivate({ listingId: LISTING_ID, sellerId: OTHER_SELLER_ID }),
    ).rejects.toMatchObject({ code: 'LISTING_NOT_FOUND' });
  });
});
