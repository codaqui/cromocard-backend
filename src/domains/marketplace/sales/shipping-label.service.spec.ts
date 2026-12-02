import { describe, expect, it, vi } from 'vitest';

import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';
import {
  FAKE_CITY_WITHOUT_AGENCY,
  FAKE_LABEL_REJECTION,
  FAKE_ZIP_CODE_LABEL_REJECTED,
} from '@/providers/shipping/fake.shipping-provider';
import {
  LabelPaidError,
  ShippingLabelRejectedError,
  ShippingProviderError,
} from '@/providers/shipping/shipping.errors';
import { ValidationError } from '@/shared/errors/http-errors';

import { elisaSender, NOW } from './sales.doubles';
import {
  BuyerDataRequiredError,
  InvalidOrderStatusError,
  SenderDataRequiredError,
} from './sales.errors';
import {
  LABEL_TEST_TIMEOUT_MS,
  labelServiceWith,
  storedLabelOrder,
} from './shipping-labels.doubles';

const jadlogOrder = () =>
  storedLabelOrder({ id: 'jadlog', shippingMethod: 'Jadlog .Package', shippingService: '3' });

const failureOf = (promise: Promise<unknown>) => promise.catch((caught: unknown) => caught);

describe('ShippingLabelService.purchase (CCD109)', () => {
  it.each([
    ['sem CPF', { cpf: null, phone: '11987654321' }, ['cpf']],
    ['sem telefone', { cpf: '94670928244', phone: null }, ['phone']],
    ['sem CPF nem telefone', { cpf: null, phone: null }, ['cpf', 'phone']],
  ])(
    'CA24: com o comprador %s, recusa com 422 sem chamar o provider',
    async (_case, data, fields) => {
      const order = storedLabelOrder();
      const { service, repository, provider } = labelServiceWith([
        { ...order, buyer: { ...order.buyer, ...data } },
      ]);
      const purchase = vi.spyOn(provider, 'purchaseLabel');

      const error = await failureOf(service.purchase('charizard', 'elisa', {}));

      expect(error).toBeInstanceOf(BuyerDataRequiredError);
      expect((error as BuyerDataRequiredError).details?.map(({ field }) => field)).toEqual(fields);
      expect(purchase).not.toHaveBeenCalled();
      expect(repository.orders[0]).toMatchObject({ status: 'PAID', shippingLabelId: null });
    },
  );

  it('recusa o pedido sem o serviço de frete, sem chamar o provider', async () => {
    const { service, provider } = labelServiceWith([storedLabelOrder({ shippingService: null })]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    const error = await failureOf(service.purchase('charizard', 'elisa', {}));

    expect(error).toBeInstanceOf(ShippingLabelRejectedError);
    expect(purchase).not.toHaveBeenCalled();
  });

  it('CA26: sem código de rastreio, o pedido fica Enviado sem rastreio e o e-mail sai sem o link', async () => {
    const { service, repository, provider, mail } = labelServiceWith([storedLabelOrder()]);
    vi.spyOn(provider, 'purchaseLabel').mockResolvedValueOnce({
      labelId: 'fake-sem-rastreio',
      trackingCode: null,
      trackingUrl: null,
    });

    const label = await service.purchase('charizard', 'elisa', {});

    expect(label).toMatchObject({ trackingCode: null, trackingUrl: null });
    expect(repository.orders[0]).toMatchObject({
      status: 'SHIPPED',
      trackingCode: null,
      trackingUrl: null,
    });
    await vi.waitFor(() => expect(mail.sent).toHaveLength(1));
    expect(mail.sent[0]?.text).not.toContain('Acompanhe a entrega');
  });

  it('CA3: compra a etiqueta, deixa o pedido Enviado com a etiqueta e o rastreio, e avisa o comprador', async () => {
    const { service, repository, mail, purchased } = labelServiceWith([storedLabelOrder()]);

    const label = await service.purchase('charizard', 'elisa', {});

    expect(repository.orders[0]).toMatchObject({
      status: 'SHIPPED',
      shippingLabelId: purchased[0],
      trackingCode: label.trackingCode,
      trackingUrl: label.trackingUrl,
      shippedAt: NOW,
    });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: 'ana@cromocard.dev',
      subject: 'Seu pedido foi enviado — Charizard VMAX',
    });
    expect(mail.sent[0]?.text).toContain(label.trackingCode);
    expect(mail.sent[0]?.text).toContain('#PED-00042');
  });

  it('CA3: se o e-mail ao comprador falhar, a etiqueta continua comprada e nada sobe como erro', async () => {
    const { service, repository, mail } = labelServiceWith([storedLabelOrder()]);
    const send = vi.spyOn(mail, 'send').mockRejectedValue(new Error('SMTP fora do ar'));

    await expect(service.purchase('charizard', 'elisa', {})).resolves.toBeDefined();
    await vi.waitFor(() => expect(send).toHaveBeenCalled());

    expect(repository.orders[0]).toMatchObject({ status: 'SHIPPED' });
  });

  it('CA18: devolve o fim do prazo para postar e o serviço do frete', async () => {
    const { service } = labelServiceWith([storedLabelOrder()]);

    await expect(service.purchase('charizard', 'elisa', {})).resolves.toMatchObject({
      shippingMethod: 'Correios SEDEX',
      shippedAt: NOW,
      postBy: new Date('2026-11-21T13:00:00Z'),
    });
  });

  it('R5: manda ao provider o serviço do checkout, o remetente, o destinatário, o pacote e a carta como declaração', async () => {
    const { service, provider } = labelServiceWith([storedLabelOrder()]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    await service.purchase('charizard', 'elisa', { agencyId: '999' });

    const [input] = purchase.mock.calls[0] ?? [];
    expect(input).toMatchObject({
      serviceId: '2',
      agencyId: undefined,
      from: { name: 'Elisa Martins', document: '37723614209', phone: '21987654321' },
      to: { name: 'Ana Beatriz Lima', document: '94670928244', phone: '11987654321' },
      package: { lengthCm: 16, widthCm: 11, heightCm: 2, weightKg: 0.1 },
      item: { name: 'Charizard VMAX #SV107', valueInCents: 175000 },
    });
  });

  it('R25: compra com o pedido travado, numa transação com tempo-limite acima das chamadas ao Melhor Envio', async () => {
    const { service, repository } = labelServiceWith([storedLabelOrder()]);

    await service.purchase('charizard', 'elisa', {});

    expect(repository.locks).toBe(1);
    expect(repository.timeouts).toEqual([LABEL_TEST_TIMEOUT_MS]);
  });

  it('CA5: com a recusa, o pedido continua Pago, sem etiqueta, e nenhum e-mail sai', async () => {
    const address = {
      ...storedLabelOrder().shippingAddress,
      zipCode: FAKE_ZIP_CODE_LABEL_REJECTED,
    };
    const { service, repository, mail } = labelServiceWith([
      storedLabelOrder({ shippingAddress: address }),
    ]);

    const error = await failureOf(service.purchase('charizard', 'elisa', {}));

    expect(error).toBeInstanceOf(ShippingLabelRejectedError);
    expect(error).toMatchObject({ details: [{ field: 'reason', message: FAKE_LABEL_REJECTION }] });
    expect(repository.orders[0]).toMatchObject({ status: 'PAID', shippingLabelId: null });
    expect(mail.sent).toEqual([]);
  });

  it.each([
    ['já enviado', { status: 'SHIPPED' as const, shippingLabelId: 'ord-1' }],
    ['cancelado', { status: 'CANCELED' as const }],
  ])('CA7: responde 422 ao pedido %s, sem comprar outra etiqueta', async (_case, overrides) => {
    const { service, provider } = labelServiceWith([storedLabelOrder(overrides)]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    await expect(service.purchase('charizard', 'elisa', {})).rejects.toBeInstanceOf(
      InvalidOrderStatusError,
    );
    expect(purchase).not.toHaveBeenCalled();
  });

  describe('etiqueta paga e geração que falhou (revisão do #64)', () => {
    const paidThenFailed = () => new LabelPaidError('fake-paga', new ShippingProviderError('fora'));

    it('guarda o id da etiqueta paga, mantém o pedido Pago e devolve o erro depois do commit', async () => {
      const { service, repository, provider, mail } = labelServiceWith([storedLabelOrder()]);
      vi.spyOn(provider, 'purchaseLabel').mockRejectedValueOnce(paidThenFailed());

      const error = await failureOf(service.purchase('charizard', 'elisa', {}));

      expect(error).toBeInstanceOf(ShippingProviderError);
      expect(repository.orders[0]).toMatchObject({ status: 'PAID', shippingLabelId: 'fake-paga' });
      expect(mail.sent).toEqual([]);
    });

    it('o retry retoma a etiqueta paga, sem comprar outra, e só então o pedido fica Enviado', async () => {
      const { service, repository, provider, mail } = labelServiceWith([storedLabelOrder()]);
      const purchase = vi.spyOn(provider, 'purchaseLabel').mockRejectedValueOnce(paidThenFailed());
      await failureOf(service.purchase('charizard', 'elisa', {}));

      await service.purchase('charizard', 'elisa', {});

      expect(purchase).toHaveBeenCalledTimes(1);
      expect(repository.orders[0]).toMatchObject({
        status: 'SHIPPED',
        shippingLabelId: 'fake-paga',
      });
      expect(mail.sent).toHaveLength(1);
    });

    it('no retry de um pedido da Jadlog não pede a agência de novo, porque a etiqueta já está paga', async () => {
      const { service, provider } = labelServiceWith([
        { ...jadlogOrder(), shippingLabelId: 'fake-paga' },
      ]);
      const resume = vi.spyOn(provider, 'resumeLabel');

      await expect(service.purchase('jadlog', 'elisa', {})).resolves.toBeDefined();
      expect(resume).toHaveBeenCalledWith('fake-paga');
    });

    it('CA25: a recusa da geração solta a etiqueta paga, e a próxima tentativa compra outra', async () => {
      const { service, repository, provider } = labelServiceWith([storedLabelOrder()]);
      const rejected = new LabelPaidError(
        'fake-recusada',
        new ShippingLabelRejectedError('CPF inválido'),
      );
      const purchase = vi.spyOn(provider, 'purchaseLabel').mockRejectedValueOnce(rejected);
      const resume = vi.spyOn(provider, 'resumeLabel');

      const error = await failureOf(service.purchase('charizard', 'elisa', {}));

      expect(error).toBeInstanceOf(ShippingLabelRejectedError);
      expect(repository.orders[0]).toMatchObject({ status: 'PAID', shippingLabelId: null });
      await service.purchase('charizard', 'elisa', {});
      expect(purchase).toHaveBeenCalledTimes(2);
      expect(resume).not.toHaveBeenCalled();
    });

    it('outro erro do provider (antes do pagamento) desfaz tudo e não guarda etiqueta', async () => {
      const { service, repository, provider } = labelServiceWith([storedLabelOrder()]);
      vi.spyOn(provider, 'purchaseLabel').mockRejectedValueOnce(new ShippingProviderError('fora'));

      await failureOf(service.purchase('charizard', 'elisa', {}));

      expect(repository.orders[0]).toMatchObject({ status: 'PAID', shippingLabelId: null });
    });

    it('o link de impressão de uma etiqueta ainda não concluída responde 404', async () => {
      const { service } = labelServiceWith([storedLabelOrder({ shippingLabelId: 'fake-paga' })]);

      await expect(service.printUrl('charizard', 'elisa')).rejects.toBeInstanceOf(
        OrderNotFoundError,
      );
    });
  });

  it('CA10: a segunda compra do mesmo pedido recebe 422 e o provider compra uma etiqueta só', async () => {
    const { service, provider } = labelServiceWith([storedLabelOrder()]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    await service.purchase('charizard', 'elisa', {});
    await expect(service.purchase('charizard', 'elisa', {})).rejects.toBeInstanceOf(
      InvalidOrderStatusError,
    );
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it('CA8: responde 404 ao pedido de outro vendedor', async () => {
    const { service } = labelServiceWith([storedLabelOrder({ sellerId: 'fabio' })]);

    await expect(service.purchase('charizard', 'elisa', {})).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
  });

  it('CA19: o pedido da Jadlog exige a agência e a leva na compra', async () => {
    const { service, provider } = labelServiceWith([jadlogOrder()]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    await expect(service.purchase('jadlog', 'elisa', {})).rejects.toBeInstanceOf(ValidationError);
    await service.purchase('jadlog', 'elisa', { agencyId: '101' });
    expect(purchase.mock.calls[0]?.[0]).toMatchObject({ serviceId: '3', agencyId: '101' });
  });

  it('CA20: sem telefone do vendedor, responde 422 com o campo que falta e não chama o provider', async () => {
    const semTelefone = storedLabelOrder({ seller: { ...elisaSender, phone: null } });
    const { service, provider } = labelServiceWith([semTelefone]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    const error = await failureOf(service.purchase('charizard', 'elisa', {}));

    expect(error).toBeInstanceOf(SenderDataRequiredError);
    expect(error).toMatchObject({ statusCode: 422, details: [{ field: 'phone' }] });
    expect(purchase).not.toHaveBeenCalled();
  });

  it('a carta sem número vai só com o nome, e o pedido sem pagamento fica sem prazo', async () => {
    const order = storedLabelOrder({
      paidAt: null,
      listing: { card: { name: 'Pikachu', number: null } },
    });
    const { service, provider } = labelServiceWith([order]);
    const purchase = vi.spyOn(provider, 'purchaseLabel');

    await expect(service.purchase('charizard', 'elisa', {})).resolves.toMatchObject({
      postBy: null,
    });
    expect(purchase.mock.calls[0]?.[0]).toMatchObject({
      serviceId: '2',
      item: { name: 'Pikachu', valueInCents: 175000 },
    });
  });
});

describe('ShippingLabelService.agencies (CCD109, CA19)', () => {
  it('lista as agências da Jadlog na cidade do endereço principal do vendedor', async () => {
    const { service } = labelServiceWith([jadlogOrder()]);

    const agencies = await service.agencies('jadlog', 'elisa');

    expect(agencies).toHaveLength(2);
    expect(agencies[0]?.name).toContain('São Paulo');
  });

  it('não lista agência para os Correios nem na cidade sem agência', async () => {
    const [address] = elisaSender.addresses;
    const semAgencia = {
      ...elisaSender,
      addresses: address ? [{ ...address, city: FAKE_CITY_WITHOUT_AGENCY }] : [],
    };
    const { service } = labelServiceWith([
      storedLabelOrder(),
      { ...jadlogOrder(), seller: semAgencia },
    ]);

    await expect(service.agencies('charizard', 'elisa')).resolves.toEqual([]);
    await expect(service.agencies('jadlog', 'elisa')).resolves.toEqual([]);
  });

  it('pede o endereço principal quando o vendedor não tem', async () => {
    const { service } = labelServiceWith([
      { ...jadlogOrder(), seller: { ...elisaSender, addresses: [] } },
    ]);

    await expect(service.agencies('jadlog', 'elisa')).rejects.toBeInstanceOf(
      SenderDataRequiredError,
    );
  });

  it('responde 404 ao pedido de outro vendedor', async () => {
    const { service } = labelServiceWith([jadlogOrder()]);

    await expect(service.agencies('jadlog', 'fabio')).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});

describe('ShippingLabelService.printUrl (CCD109, CA4)', () => {
  it('pede ao provider o link da etiqueta do pedido', async () => {
    const { service } = labelServiceWith([
      storedLabelOrder({ status: 'SHIPPED', shippingLabelId: 'fake-9' }),
    ]);

    await expect(service.printUrl('charizard', 'elisa')).resolves.toBe(
      'http://localhost:3000/api/v1/shipping/fake-labels/fake-9',
    );
  });

  it('responde 404 sem etiqueta ou para outro vendedor', async () => {
    const { service } = labelServiceWith([storedLabelOrder()]);

    await expect(service.printUrl('charizard', 'elisa')).rejects.toBeInstanceOf(OrderNotFoundError);
    await expect(service.printUrl('charizard', 'fabio')).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
