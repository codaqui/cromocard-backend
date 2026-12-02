import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { FakeShippingProvider } from '@/providers/shipping/fake.shipping-provider';
import type {
  ShippingQuoteProvider,
  ShippingQuoteInput,
} from '@/providers/shipping/shipping.provider';
import { ShippingProviderError } from '@/providers/shipping/shipping.errors';

import { ShippingQuoter } from './shipping-quoter';

const listing = (addresses = [{ zipCode: '04538-132' }]) => ({
  price: new Prisma.Decimal('1750.00'),
  seller: { addresses },
});

function recordingProvider() {
  const calls: ShippingQuoteInput[] = [];
  const provider: ShippingQuoteProvider = {
    quote: (input) => {
      calls.push(input);
      return new FakeShippingProvider().quote(input);
    },
  };
  return { provider, calls };
}

describe('ShippingQuoter', () => {
  it('CA1: cota do CEP do vendedor para o de entrega, com o pacote de uma carta e o preço declarado', async () => {
    const { provider, calls } = recordingProvider();

    const options = await new ShippingQuoter(provider).quote(listing(), '01310-200');

    expect(calls[0]).toEqual({
      fromZipCode: '04538-132',
      toZipCode: '01310-200',
      package: { lengthCm: 16, widthCm: 11, heightCm: 2, weightKg: 0.1 },
      declaredValueInCents: 175000,
    });
    expect(
      options.map(({ carrier, service, price }) => `${carrier} ${service} ${price.toFixed(2)}`),
    ).toEqual(['Jadlog .Package 19.80', 'Correios PAC 22.90', 'Correios SEDEX 38.40']);
  });

  it('CA10: sem frete para o CEP responde NO_SHIPPING_AVAILABLE', async () => {
    await expect(
      new ShippingQuoter(new FakeShippingProvider()).quote(listing(), '69900-000'),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'NO_SHIPPING_AVAILABLE',
    });
  });

  it('CA26: vendedor sem endereço principal responde SELLER_WITHOUT_ADDRESS sem chamar o provider', async () => {
    const { provider, calls } = recordingProvider();

    await expect(
      new ShippingQuoter(provider).quote(listing([]), '01310-200'),
    ).rejects.toMatchObject({
      code: 'SELLER_WITHOUT_ADDRESS',
    });
    expect(calls).toHaveLength(0);
  });

  it('CA23: a falha do provider sobe como SHIPPING_PROVIDER_ERROR', async () => {
    const failing: ShippingQuoteProvider = {
      quote: () => Promise.reject(new ShippingProviderError()),
    };

    await expect(new ShippingQuoter(failing).quote(listing(), '01310-200')).rejects.toMatchObject({
      statusCode: 502,
      code: 'SHIPPING_PROVIDER_ERROR',
    });
  });

  it('CA2: acha o serviço escolhido, e o serviço que sumiu responde NO_SHIPPING_AVAILABLE', async () => {
    const quoter = new ShippingQuoter(new FakeShippingProvider());

    const sedex = await quoter.find(listing(), '01310-200', '2');

    expect(sedex).toMatchObject({ carrier: 'Correios', service: 'SEDEX' });
    await expect(quoter.find(listing(), '01310-200', '99')).rejects.toMatchObject({
      code: 'NO_SHIPPING_AVAILABLE',
    });
  });
});
