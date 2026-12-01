import { logger } from '@/config/logger';
import { z } from '@/lib/zod';

import { melhorEnvioFailure, type MelhorEnvioClient } from './melhor-envio.client';
import { insuranceValueInReais } from './melhor-envio.insurance';
import type { Carrier, ShippingOption, ShippingQuoteInput } from './shipping.provider';
import { digitsOfZipCode } from './zip-code';

const CALCULATE_PATH = '/api/v2/me/shipment/calculate';
const CARRIERS: readonly Carrier[] = ['Correios', 'Jadlog'];
const QUOTED_SERVICES = '1,2,3,4,17';
const CENTS_PER_REAL = 100;

const moneyInCents = z
  .union([z.string().trim().min(1), z.number()])
  .transform(Number)
  .pipe(z.number().nonnegative())
  .transform((reais) => Math.round(reais * CENTS_PER_REAL));

const quotedServiceSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  name: z.string(),
  price: moneyInCents.optional(),
  custom_price: moneyInCents.optional(),
  delivery_time: z.number().int().optional(),
  custom_delivery_time: z.number().int().optional(),
  error: z.string().optional(),
  company: z.object({ name: z.string() }),
});

type QuotedService = z.infer<typeof quotedServiceSchema>;

const calculateResponseSchema = z.array(z.unknown());

function isCarrier(name: string): name is Carrier {
  return (CARRIERS as readonly string[]).includes(name);
}

function quotedServiceOf(item: unknown): QuotedService[] {
  const service = quotedServiceSchema.safeParse(item);
  if (service.success) return [service.data];
  logger.warn({ provider: 'melhor-envio' }, 'Serviço do Melhor Envio com formato inesperado');
  return [];
}

function toOptions(service: QuotedService): ShippingOption[] {
  const priceInCents = service.custom_price ?? service.price;
  const deliveryDays = service.custom_delivery_time ?? service.delivery_time;
  const carrier = service.company.name;
  if (
    service.error ||
    priceInCents === undefined ||
    deliveryDays === undefined ||
    !isCarrier(carrier)
  )
    return [];
  return [{ serviceId: service.id, carrier, service: service.name, priceInCents, deliveryDays }];
}

function calculateBodyOf({
  fromZipCode,
  toZipCode,
  package: box,
  declaredValueInCents,
}: ShippingQuoteInput) {
  return {
    from: { postal_code: digitsOfZipCode(fromZipCode) },
    to: { postal_code: digitsOfZipCode(toZipCode) },
    package: {
      height: box.heightCm,
      width: box.widthCm,
      length: box.lengthCm,
      weight: box.weightKg,
    },
    options: {
      insurance_value: insuranceValueInReais(declaredValueInCents),
      receipt: false,
      own_hand: false,
    },
    services: QUOTED_SERVICES,
  };
}

export async function quoteWithMelhorEnvio(
  client: MelhorEnvioClient,
  input: ShippingQuoteInput,
): Promise<ShippingOption[]> {
  const request = { path: CALCULATE_PATH, method: 'POST' as const, body: calculateBodyOf(input) };
  const services = calculateResponseSchema.safeParse(await client.sendOk(request));
  if (!services.success) throw melhorEnvioFailure('formato inesperado', request);
  return services.data.flatMap(quotedServiceOf).flatMap(toOptions);
}
