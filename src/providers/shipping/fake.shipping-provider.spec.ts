import { describe, expect, it } from 'vitest';

import {
  FAKE_AGENCY_REQUIRED,
  FAKE_CITY_WITHOUT_AGENCY,
  FAKE_LABEL_REJECTION,
  FAKE_OFFLINE_LABEL_SUFFIX,
  FAKE_POSTED_LABEL_SUFFIX,
  FAKE_WEBHOOK_SECRET,
  FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED,
  FAKE_ZIP_CODE_LABEL_REJECTED,
  FAKE_ZIP_CODE_WITHOUT_SHIPPING,
  FakeShippingProvider,
} from './fake.shipping-provider';
import { buyerParty, labelInput } from './shipping.doubles';
import { signShippingWebhook } from './shipping-webhook';
import {
  LabelPaidError,
  ShippingLabelRejectedError,
  ShippingProviderError,
} from './shipping.errors';

const quote = (toZipCode: string) =>
  new FakeShippingProvider().quote({
    fromZipCode: '01310-100',
    toZipCode,
    package: { heightCm: 2, widthCm: 11, lengthCm: 16, weightKg: 0.1 },
    declaredValueInCents: 15000,
  });

describe('FakeShippingProvider', () => {
  it('cota Correios e Jadlog com preço em centavos e prazo fixos', async () => {
    const options = await quote('20040-020');

    expect(options.map(({ carrier, service }) => `${carrier} ${service}`)).toEqual([
      'Jadlog .Package',
      'Correios PAC',
      'Correios SEDEX',
    ]);
    expect(options.map(({ priceInCents }) => priceInCents)).toEqual([1980, 2290, 3840]);
    expect(options.every(({ deliveryDays }) => deliveryDays > 0)).toBe(true);
  });

  it('não tem frete para o CEP de teste, com ou sem hífen (CA10)', async () => {
    await expect(quote(FAKE_ZIP_CODE_WITHOUT_SHIPPING)).resolves.toEqual([]);
    await expect(quote('69900-000')).resolves.toEqual([]);
  });

  it('CCD109 CA3: compra etiquetas diferentes, cada uma com o código e o link de rastreio', async () => {
    const provider = new FakeShippingProvider();

    const first = await provider.purchaseLabel(labelInput());
    const second = await provider.purchaseLabel(labelInput());

    expect(first.labelId).not.toBe(second.labelId);
    expect(first.trackingCode).toMatch(/^FK[0-9A-Z]+BR$/);
    expect(first.trackingUrl).toBe(
      `https://www.melhorrastreio.com.br/rastreio/${first.trackingCode}`,
    );
  });

  it('CCD109: no CEP de teste a etiqueta é paga e o passo seguinte falha, com o id para o retry', async () => {
    const provider = new FakeShippingProvider();
    const input = labelInput({
      to: {
        ...buyerParty,
        address: { ...buyerParty.address, zipCode: FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED },
      },
    });

    const error = await provider.purchaseLabel(input).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LabelPaidError);
    expect(error).toMatchObject({ labelId: expect.stringMatching(/^fake-/) as string });
    expect((error as LabelPaidError).failure).toBeInstanceOf(ShippingProviderError);
  });

  it('CCD109: retoma uma etiqueta já paga com o mesmo código de rastreio, sem comprar outra', async () => {
    const provider = new FakeShippingProvider();
    const bought = await provider.purchaseLabel(labelInput());

    await expect(provider.resumeLabel(bought.labelId)).resolves.toEqual(bought);
  });

  it.each([
    [
      'o CEP de teste',
      labelInput({
        to: {
          ...buyerParty,
          address: { ...buyerParty.address, zipCode: FAKE_ZIP_CODE_LABEL_REJECTED },
        },
      }),
      FAKE_LABEL_REJECTION,
    ],
    ['a Jadlog sem agência', labelInput({ serviceId: '3' }), FAKE_AGENCY_REQUIRED],
  ])('CCD109 CA5: recusa a etiqueta para %s', async (_case, input, reason) => {
    const error = await new FakeShippingProvider()
      .purchaseLabel(input)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ShippingLabelRejectedError);
    expect(error).toMatchObject({ details: [{ field: 'reason', message: reason }] });
  });

  it('compra a etiqueta da Jadlog com a agência', async () => {
    await expect(
      new FakeShippingProvider().purchaseLabel(labelInput({ serviceId: '3', agencyId: '101' })),
    ).resolves.toHaveProperty('labelId');
  });

  it('imprime pela página de exemplo configurada ou pela da API local', async () => {
    await expect(
      new FakeShippingProvider({ printBaseUrl: 'https://api.dev/x' }).labelPrintUrl('fake 1'),
    ).resolves.toBe('https://api.dev/x/fake%201');
    await expect(new FakeShippingProvider().labelPrintUrl('fake-1')).resolves.toBe(
      'http://localhost:3000/api/v1/shipping/fake-labels/fake-1',
    );
  });

  it('CCD109 CA19: lista duas agências na cidade e nenhuma na cidade de teste', async () => {
    const provider = new FakeShippingProvider();

    await expect(
      provider.agencies({ carrier: 'Jadlog', city: 'Rio de Janeiro', state: 'RJ' }),
    ).resolves.toHaveLength(2);
    await expect(
      provider.agencies({ carrier: 'Jadlog', city: FAKE_CITY_WITHOUT_AGENCY, state: 'RR' }),
    ).resolves.toEqual([]);
  });

  it('CCD109 CA21: lê a postagem assinada com o segredo de teste ou o configurado', () => {
    const body = Buffer.from(
      JSON.stringify({
        event: 'order.posted',
        data: { id: 'fake-1', posted_at: '2026-11-20T10:00:00Z' },
      }),
    );

    expect(
      new FakeShippingProvider().parseShipmentEvent(
        body,
        signShippingWebhook(body, FAKE_WEBHOOK_SECRET),
      ),
    ).toMatchObject({ type: 'posted', labelId: 'fake-1' });
    expect(
      new FakeShippingProvider({ webhookSecret: 's2' }).parseShipmentEvent(
        body,
        signShippingWebhook(body, 's2'),
      ),
    ).toMatchObject({ type: 'posted', labelId: 'fake-1' });
  });

  it('CCD110 CA1: lê a entrega assinada com o segredo de teste', () => {
    const body = Buffer.from(
      JSON.stringify({
        event: 'order.delivered',
        data: { id: 'fake-1', delivered_at: '2026-11-22T18:40:00+00:00' },
      }),
    );

    expect(
      new FakeShippingProvider().parseShipmentEvent(
        body,
        signShippingWebhook(body, FAKE_WEBHOOK_SECRET),
      ),
    ).toEqual({ type: 'delivered', labelId: 'fake-1', at: new Date('2026-11-22T18:40:00Z') });
  });

  it('CCD111 CA23: cancela a etiqueta comum e não cancela a já postada', async () => {
    const provider = new FakeShippingProvider();

    await expect(provider.cancelLabel('fake-abc1')).resolves.toBe('CANCELED');
    await expect(provider.cancelLabel(`fake-abc2${FAKE_POSTED_LABEL_SUFFIX}`)).resolves.toBe(
      'NOT_CANCELLABLE',
    );
  });

  it('CCD111 CA23: simula o Melhor Envio fora do ar', async () => {
    await expect(
      new FakeShippingProvider().cancelLabel(`fake-abc3${FAKE_OFFLINE_LABEL_SUFFIX}`),
    ).rejects.toBeInstanceOf(ShippingProviderError);
  });
});
