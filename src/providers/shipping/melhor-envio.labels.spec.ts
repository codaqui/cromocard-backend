import { describe, expect, it, vi } from 'vitest';

import { MelhorEnvioShippingProvider } from './melhor-envio.shipping-provider';
import { rejectionReasonOf } from './melhor-envio.labels';
import { labelInput } from './shipping.doubles';
import { signShippingWebhook } from './shipping-webhook';
import {
  InvalidShippingSignatureError,
  LABEL_FAILURE_MESSAGE,
  LabelPaidError,
  ShippingLabelRejectedError,
  ShippingProviderError,
} from './shipping.errors';

const BASE = 'https://sandbox.melhorenvio.com.br';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

const urlOf = (input: string | URL | Request) =>
  input instanceof Request ? input.url : input.toString();

function providerWith(routes: Record<string, Route>) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation((input, init) => {
    const url = urlOf(input);
    const key = Object.keys(routes).find((path) => url.startsWith(`${BASE}${path}`));
    if (!key) return Promise.reject(new TypeError(`sem rota para ${url}`));
    return Promise.resolve(routes[key]?.(url, init) ?? json({}, 404));
  });
  const pause = vi.fn<(milliseconds: number) => Promise<void>>().mockResolvedValue(undefined);
  const provider = new MelhorEnvioShippingProvider({
    baseUrl: BASE,
    token: 'token-teste',
    fetch,
    pause,
  });
  return { provider, fetch, pause };
}

const happyRoutes = (overrides: Record<string, Route> = {}): Record<string, Route> => ({
  '/api/v2/me/cart': () => json({ id: 'ord-123' }),
  '/api/v2/me/shipment/checkout': () => json({ purchase: { id: 'pur-1' } }),
  '/api/v2/me/shipment/generate': () =>
    json({
      generate_key: 'a359cdea-752e-4c4b-a18c-d2b42347ba46',
      'ord-123': { message: 'Envio encaminhado para geração', status: true },
    }),
  '/api/v2/me/orders/ord-123': () => json({ tracking: 'AA123456789BR', self_tracking: 'ME123' }),
  ...overrides,
});

const bodyOf = (fetch: ReturnType<typeof providerWith>['fetch'], path: string): unknown => {
  const call = fetch.mock.calls.find(([url]) => urlOf(url) === `${BASE}${path}`);
  return JSON.parse(call?.[1]?.body as string);
};

describe('MelhorEnvioShippingProvider — etiqueta (CCD109)', () => {
  it('CA3: põe no carrinho, compra, gera e devolve o código da transportadora e o link de rastreio', async () => {
    const { provider, fetch } = providerWith(happyRoutes());

    await expect(provider.purchaseLabel(labelInput())).resolves.toEqual({
      labelId: 'ord-123',
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    });
    expect(fetch.mock.calls.map(([url]) => urlOf(url).replace(BASE, ''))).toEqual([
      '/api/v2/me/cart',
      '/api/v2/me/shipment/checkout',
      '/api/v2/me/shipment/generate',
      '/api/v2/me/orders/ord-123',
    ]);
    expect(bodyOf(fetch, '/api/v2/me/shipment/checkout')).toEqual({ orders: ['ord-123'] });
  });

  it('R5: manda envio não comercial com declaração de conteúdo, CPF e telefone só com dígitos, o valor declarado em reais e o seguro limitado a R$ 1.000,00', async () => {
    const { provider, fetch } = providerWith(happyRoutes());

    await provider.purchaseLabel(labelInput());

    const { to, ...cart } = bodyOf(fetch, '/api/v2/me/cart') as Record<string, unknown>;
    expect(to).toMatchObject({
      document: '94670928244',
      complement: 'Apto 81',
      postal_code: '01304001',
    });
    expect(cart).toEqual({
      service: 2,
      from: {
        name: 'Elisa Martins',
        phone: '21987654321',
        email: 'elisa@cromocard.dev',
        document: '37723614209',
        address: 'Avenida Rio Branco',
        complement: '',
        number: '156',
        district: 'Centro',
        city: 'Rio de Janeiro',
        state_abbr: 'RJ',
        country_id: 'BR',
        postal_code: '20040020',
      },
      products: [{ name: 'Charizard VMAX #SV107', quantity: 1, unitary_value: 1750 }],
      volumes: [{ height: 2, width: 11, length: 16, weight: 0.1 }],
      options: {
        insurance_value: 1000,
        receipt: false,
        own_hand: false,
        reverse: false,
        non_commercial: true,
      },
    });
  });

  it('R19: leva a agência escolhida no carrinho da Jadlog', async () => {
    const { provider, fetch } = providerWith(happyRoutes());

    await provider.purchaseLabel(labelInput({ serviceId: '3', agencyId: '101' }));

    expect(bodyOf(fetch, '/api/v2/me/cart')).toMatchObject({ service: 3, agency: 101 });
  });

  it('usa o rastreio do Melhor Envio enquanto a transportadora não deu o código', async () => {
    const { provider } = providerWith(
      happyRoutes({
        '/api/v2/me/orders/ord-123': () => json({ tracking: null, self_tracking: 'ME123' }),
      }),
    );

    await expect(provider.purchaseLabel(labelInput())).resolves.toMatchObject({
      trackingCode: 'ME123',
    });
  });

  it('CA26: sem código nenhum, devolve o rastreio nulo, nunca o id interno da etiqueta', async () => {
    const { provider } = providerWith(happyRoutes({ '/api/v2/me/orders/ord-123': () => json({}) }));

    await expect(provider.purchaseLabel(labelInput())).resolves.toEqual({
      labelId: 'ord-123',
      trackingCode: null,
      trackingUrl: null,
    });
  });

  it('espera o código da transportadora, que o Melhor Envio preenche segundos depois da geração', async () => {
    const replies = [
      { tracking: null, self_tracking: null },
      { tracking: null, self_tracking: null },
      { tracking: 'QH60994526BR', self_tracking: 'ME26006S7Y1BR' },
    ];
    const { provider, pause } = providerWith(
      happyRoutes({ '/api/v2/me/orders/ord-123': () => json(replies.shift()) }),
    );

    await expect(provider.purchaseLabel(labelInput())).resolves.toMatchObject({
      trackingCode: 'QH60994526BR',
    });
    expect(pause.mock.calls).toEqual([[1000], [1000]]);
  });

  it('para de esperar depois de 5 consultas e fica com o rastreio do Melhor Envio', async () => {
    const { provider, fetch, pause } = providerWith(
      happyRoutes({
        '/api/v2/me/orders/ord-123': () => json({ tracking: null, self_tracking: 'ME123' }),
      }),
    );

    await expect(provider.purchaseLabel(labelInput())).resolves.toMatchObject({
      trackingCode: 'ME123',
    });
    const orderReads = fetch.mock.calls.filter(([url]) => urlOf(url).endsWith('/orders/ord-123'));
    expect(orderReads).toHaveLength(5);
    expect(pause).toHaveBeenCalledTimes(4);
  });

  it.each<[string, Record<string, Route>, string]>([
    [
      'o carrinho responde 422 com o erro do campo',
      {
        '/api/v2/me/cart': () =>
          json(
            {
              message: 'Dados inválidos',
              errors: { 'to.document': ['CPF do destinatário inválido.'] },
            },
            422,
          ),
      },
      'CPF do destinatário inválido.',
    ],
    [
      'a compra responde sem saldo',
      { '/api/v2/me/shipment/checkout': () => json({ error: 'Saldo insuficiente.' }, 422) },
      'Saldo insuficiente.',
    ],
  ])('CA5: recusa com o motivo, sem etiqueta paga, quando %s', async (_case, overrides, reason) => {
    const { provider } = providerWith(happyRoutes(overrides));

    const error = await provider.purchaseLabel(labelInput()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ShippingLabelRejectedError);
    expect(error).not.toBeInstanceOf(LabelPaidError);
    expect(error).toMatchObject({ details: [{ field: 'reason', message: reason }] });
  });

  it.each<[string, Record<string, Route>, string]>([
    [
      'a geração não sai',
      {
        '/api/v2/me/shipment/generate': () =>
          json({ 'ord-123': { status: false, message: 'Agência inválida.' } }),
      },
      'Agência inválida.',
    ],
    [
      'a geração não sai, mesmo com o generate_key ao lado',
      {
        '/api/v2/me/shipment/generate': () =>
          json({ generate_key: 'k-1', 'ord-123': { status: false, message: 'Agência inválida.' } }),
      },
      'Agência inválida.',
    ],
    [
      'a geração não traz o pedido',
      { '/api/v2/me/shipment/generate': () => json({ generate_key: 'k-1' }) },
      'Etiqueta recusada pelo Melhor Envio.',
    ],
    [
      'a geração traz o pedido num formato inesperado',
      { '/api/v2/me/shipment/generate': () => json({ 'ord-123': 'gerada' }) },
      'Etiqueta recusada pelo Melhor Envio.',
    ],
  ])('CA5: recusa com o motivo quando %s', async (_case, overrides, reason) => {
    const { provider } = providerWith(happyRoutes(overrides));

    const error = await provider.purchaseLabel(labelInput()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LabelPaidError);
    expect(error).toMatchObject({ labelId: 'ord-123' });
    const { failure } = error as LabelPaidError;
    expect(failure).toBeInstanceOf(ShippingLabelRejectedError);
    expect(failure).toMatchObject({
      statusCode: 422,
      details: [{ field: 'reason', message: reason }],
    });
  });

  it('com a etiqueta já paga, a falha da consulta do pedido leva o id dela para o retry', async () => {
    const { provider } = providerWith(
      happyRoutes({ '/api/v2/me/orders/ord-123': () => json({}, 503) }),
    );

    const error = await provider.purchaseLabel(labelInput()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LabelPaidError);
    expect(error).toMatchObject({ labelId: 'ord-123' });
    expect((error as LabelPaidError).failure).toBeInstanceOf(ShippingProviderError);
  });

  it('retoma a etiqueta paga só com gerar e rastrear, sem pôr no carrinho nem pagar de novo', async () => {
    const { provider, fetch } = providerWith(happyRoutes());

    await expect(provider.resumeLabel('ord-123')).resolves.toMatchObject({
      labelId: 'ord-123',
      trackingCode: 'AA123456789BR',
    });
    const paths = fetch.mock.calls.map(([url]) => urlOf(url).replace(BASE, ''));
    expect(paths).not.toContain('/api/v2/me/cart');
    expect(paths).not.toContain('/api/v2/me/shipment/checkout');
    expect(paths).toContain('/api/v2/me/shipment/generate');
  });

  it('a retomada que falha de novo continua devolvendo o id da etiqueta paga', async () => {
    const { provider } = providerWith(
      happyRoutes({ '/api/v2/me/shipment/generate': () => json({ message: 'Erro' }, 500) }),
    );

    const error = await provider.resumeLabel('ord-123').catch((caught: unknown) => caught);

    expect(error).toMatchObject({ labelId: 'ord-123' });
    expect(error).toBeInstanceOf(LabelPaidError);
  });

  it.each<[string, Record<string, Route>]>([
    ['o token é recusado', { '/api/v2/me/cart': () => json({ message: 'Unauthenticated.' }, 401) }],
    [
      'o Melhor Envio cai',
      { '/api/v2/me/shipment/checkout': () => json({ message: 'Erro' }, 500) },
    ],
    ['a rede falha', { '/api/v2/me/cart': () => Promise.reject(new TypeError('fetch failed')) }],
    ['o carrinho muda de formato', { '/api/v2/me/cart': () => json({ protocol: 'x' }) }],
  ])(
    'lança SHIPPING_PROVIDER_ERROR com a mensagem da etiqueta quando %s',
    async (_case, overrides) => {
      const { provider } = providerWith(happyRoutes(overrides));

      const error = await provider.purchaseLabel(labelInput()).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ShippingProviderError);
      expect(error).toMatchObject({ statusCode: 502, message: LABEL_FAILURE_MESSAGE });
    },
  );

  it('CA4: pede o link público de impressão da etiqueta', async () => {
    const { provider, fetch } = providerWith({
      '/api/v2/me/shipment/print': () => json({ url: 'https://melhorenvio.com.br/imprimir/abc' }),
    });

    await expect(provider.labelPrintUrl('ord-123')).resolves.toBe(
      'https://melhorenvio.com.br/imprimir/abc',
    );
    expect(bodyOf(fetch, '/api/v2/me/shipment/print')).toEqual({
      mode: 'public',
      orders: ['ord-123'],
    });
  });

  it('falha a impressão quando o link não vem', async () => {
    const { provider } = providerWith({ '/api/v2/me/shipment/print': () => json({}) });

    await expect(provider.labelPrintUrl('ord-123')).rejects.toBeInstanceOf(ShippingProviderError);
  });

  it('CA19: busca as agências da Jadlog na cidade e na UF, com o endereço legível', async () => {
    const { provider, fetch } = providerWith({
      '/api/v2/me/shipment/agencies': () =>
        json([
          {
            id: 101,
            name: 'Jadlog Centro',
            address: { address: 'Rua das Flores', number: '120', district: 'Centro' },
          },
          { id: 102, name: 'Jadlog Sem Endereço', address: null },
        ]),
    });

    await expect(
      provider.agencies({ carrier: 'Jadlog', city: 'Rio de Janeiro', state: 'RJ' }),
    ).resolves.toEqual([
      { id: '101', name: 'Jadlog Centro', address: 'Rua das Flores, 120 - Centro' },
      { id: '102', name: 'Jadlog Sem Endereço', address: '' },
    ]);
    const url = new URL(urlOf(fetch.mock.calls[0]?.[0] ?? ''));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      company: '2',
      country: 'BR',
      state: 'RJ',
      city: 'Rio de Janeiro',
    });
  });
});

const cancelRoutes = (overrides: Record<string, Route> = {}): Record<string, Route> => ({
  '/api/v2/me/orders/ord-123': () => json({ id: 'ord-123', status: 'released' }),
  '/api/v2/me/shipment/cancellable': () =>
    json({ 'ord-123': { cancellable: true, uncancellable_reason: null, time: 12 } }),
  '/api/v2/me/shipment/cancel': () =>
    json({
      key: 'a359ce73-e2c5-4800-9bc4-adfa8371f0d4',
      'ord-123': { canceled: true, status: 'pending' },
    }),
  ...overrides,
});

describe('MelhorEnvioShippingProvider — cancelamento da etiqueta (CCD111)', () => {
  it('CA23: confere o status, pergunta se pode cancelar e cancela a etiqueta com o motivo das integrações', async () => {
    const { provider, fetch } = providerWith(cancelRoutes());

    await expect(provider.cancelLabel('ord-123')).resolves.toBe('CANCELED');
    expect(fetch.mock.calls.map(([url]) => urlOf(url).replace(BASE, ''))).toEqual([
      '/api/v2/me/orders/ord-123',
      '/api/v2/me/shipment/cancellable',
      '/api/v2/me/shipment/cancel',
    ]);
    expect(bodyOf(fetch, '/api/v2/me/shipment/cancellable')).toEqual({ orders: ['ord-123'] });
    expect(bodyOf(fetch, '/api/v2/me/shipment/cancel')).toEqual({
      order: {
        id: 'ord-123',
        reason_id: '2',
        description: 'Pedido cancelado e reembolsado pela CromoCard.',
      },
    });
  });

  it('CA23: a etiqueta já postada não pode ser cancelada e nada é cancelado', async () => {
    const { provider, fetch } = providerWith(
      cancelRoutes({
        '/api/v2/me/shipment/cancellable': () =>
          json({ 'ord-123': { cancellable: false, time: 0 } }),
      }),
    );

    await expect(provider.cancelLabel('ord-123')).resolves.toBe('NOT_CANCELLABLE');
    expect(fetch.mock.calls.map(([url]) => urlOf(url))).not.toContain(
      `${BASE}/api/v2/me/shipment/cancel`,
    );
  });

  it('CA23: a resposta sem a etiqueta conta como não cancelável', async () => {
    const { provider } = providerWith(
      cancelRoutes({ '/api/v2/me/shipment/cancellable': () => json({}) }),
    );

    await expect(provider.cancelLabel('ord-123')).resolves.toBe('NOT_CANCELLABLE');
  });

  it('CA23: a etiqueta cancelada numa tentativa anterior conta como cancelada, sem cancelar de novo', async () => {
    const { provider, fetch } = providerWith(
      cancelRoutes({ '/api/v2/me/orders/ord-123': () => json({ status: 'canceled' }) }),
    );

    await expect(provider.cancelLabel('ord-123')).resolves.toBe('CANCELED');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Record<string, Route>]>([
    ['o status da etiqueta não responde', { '/api/v2/me/orders/ord-123': () => json({}, 503) }],
    [
      'a consulta de cancelamento falha',
      { '/api/v2/me/shipment/cancellable': () => json({ message: 'Erro' }, 500) },
    ],
    [
      'a consulta de cancelamento muda de formato',
      { '/api/v2/me/shipment/cancellable': () => json({ 'ord-123': 'sim' }) },
    ],
    [
      'o cancelamento não sai',
      {
        '/api/v2/me/shipment/cancel': () =>
          json({ key: 'k-1', 'ord-123': { canceled: false, status: 'released' } }),
      },
    ],
    [
      'o cancelamento volta sem a etiqueta',
      { '/api/v2/me/shipment/cancel': () => json({ key: 'k-1' }) },
    ],
    [
      'o cancelamento volta com a etiqueta num formato inesperado',
      { '/api/v2/me/shipment/cancel': () => json({ key: 'k-1', 'ord-123': 'cancelada' }) },
    ],
    [
      'a rede falha no cancelamento',
      { '/api/v2/me/shipment/cancel': () => Promise.reject(new TypeError('fetch failed')) },
    ],
  ])('CA23: lança SHIPPING_PROVIDER_ERROR quando %s', async (_case, overrides) => {
    const { provider } = providerWith(cancelRoutes(overrides));

    const error = await provider.cancelLabel('ord-123').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ShippingProviderError);
    expect(error).toMatchObject({ statusCode: 502, message: LABEL_FAILURE_MESSAGE });
  });
});

describe('MelhorEnvioShippingProvider — webhook (CCD109 e CCD110)', () => {
  const provider = new MelhorEnvioShippingProvider({
    baseUrl: BASE,
    token: 't',
    webhookSecret: 'app',
  });

  it('CCD109 CA21: confere a assinatura com o segredo do app e lê a postagem', () => {
    const body = Buffer.from(JSON.stringify({ event: 'order.posted', data: { id: 'ord-123' } }));

    expect(provider.parseShipmentEvent(body, signShippingWebhook(body, 'app'))).toMatchObject({
      type: 'posted',
      labelId: 'ord-123',
    });
    expect(() => provider.parseShipmentEvent(body, signShippingWebhook(body, 'outro'))).toThrow(
      InvalidShippingSignatureError,
    );
  });

  it('CCD110 CA1: lê a entrega com a data no formato do webhook, em ISO com fuso', () => {
    const body = Buffer.from(
      JSON.stringify({
        event: 'order.delivered',
        data: { id: 'ord-123', delivered_at: '2026-11-22T12:00:00+00:00' },
      }),
    );

    expect(provider.parseShipmentEvent(body, signShippingWebhook(body, 'app'))).toEqual({
      type: 'delivered',
      labelId: 'ord-123',
      at: new Date('2026-11-22T12:00:00Z'),
    });
  });
});

describe('rejectionReasonOf', () => {
  it.each([
    ['a mensagem', { message: 'Serviço indisponível.' }, 'Serviço indisponível.'],
    ['um corpo sem texto', {}, 'Etiqueta recusada pelo Melhor Envio.'],
    ['um corpo que não é objeto', 'erro', 'Etiqueta recusada pelo Melhor Envio.'],
  ])('usa %s', (_case, body, reason) => {
    expect(rejectionReasonOf(body)).toBe(reason);
  });
});
