import { z } from '@/lib/zod';

import {
  MELHOR_ENVIO_TIMEOUT_MS,
  melhorEnvioFailure,
  type MelhorEnvioClient,
  type MelhorEnvioReply,
  type MelhorEnvioRequest,
  type Pause,
} from './melhor-envio.client';
import { insuranceValueInReais } from './melhor-envio.insurance';
import {
  LABEL_FAILURE_MESSAGE,
  LabelPaidError,
  ShippingLabelRejectedError,
} from './shipping.errors';
import type {
  AgencyQuery,
  LabelCancellation,
  LabelPurchaseInput,
  PurchasedLabel,
  ShippingAgency,
  ShippingParty,
} from './shipping.provider';
import { trackingUrlOf } from './tracking-url';
import { digitsOfZipCode } from './zip-code';

const API = '/api/v2/me';
const CENTS_PER_REAL = 100;
const COMPANY_ID = { Correios: 1, Jadlog: 2 } as const;
const UNAUTHORIZED_STATUSES = [401, 403];
const FALLBACK_REASON = 'Etiqueta recusada pelo Melhor Envio.';
const CANCELED_STATUS = 'canceled';
const INTEGRATION_CANCEL_REASON_ID = '2';
const CANCEL_DESCRIPTION = 'Pedido cancelado e reembolsado pela CromoCard.';
const TRACKING_ATTEMPTS = 5;
const TRACKING_RETRY_MS = 1_000;
const PAID_LABEL_STEPS = 3;

export const MELHOR_ENVIO_LABEL_MAX_MS =
  (PAID_LABEL_STEPS + TRACKING_ATTEMPTS) * MELHOR_ENVIO_TIMEOUT_MS +
  (TRACKING_ATTEMPTS - 1) * TRACKING_RETRY_MS;

const cartSchema = z.object({ id: z.union([z.string(), z.number()]).transform(String) });
const keyedRepliesSchema = z.record(z.string(), z.unknown());
const generatedLabelSchema = z.object({ status: z.boolean(), message: z.string().optional() });
const orderSchema = z.object({
  tracking: z.string().trim().min(1).nullish(),
  self_tracking: z.string().trim().min(1).nullish(),
});
const labelStatusSchema = z.object({ status: z.string().nullish() });
const cancellableSchema = z.object({ cancellable: z.boolean() });
const canceledSchema = z.object({ canceled: z.boolean() });
type GeneratedOrder = z.infer<typeof orderSchema>;
const printSchema = z.object({ url: z.url() });
const rejectionSchema = z.object({
  message: z.string().optional(),
  error: z.string().optional(),
  errors: z.record(z.string(), z.array(z.string())).optional(),
});
const agencySchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  name: z.string(),
  address: z
    .object({
      address: z.string().nullish(),
      number: z.string().nullish(),
      district: z.string().nullish(),
    })
    .nullish(),
});

const reais = (cents: number) => cents / CENTS_PER_REAL;
const sleep: Pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const digits = (value: string) => value.replace(/\D/g, '');

function partyOf({ name, document, phone, email, address }: ShippingParty) {
  return {
    name,
    phone: digits(phone),
    email,
    document: digits(document),
    address: address.street,
    complement: address.complement ?? '',
    number: address.number,
    district: address.neighborhood,
    city: address.city,
    state_abbr: address.state,
    country_id: 'BR',
    postal_code: digitsOfZipCode(address.zipCode),
  };
}

function cartBodyOf(input: LabelPurchaseInput) {
  const { package: box, item } = input;
  return {
    service: Number(input.serviceId),
    ...(input.agencyId ? { agency: Number(input.agencyId) } : {}),
    from: partyOf(input.from),
    to: partyOf(input.to),
    products: [{ name: item.name, quantity: 1, unitary_value: reais(item.valueInCents) }],
    volumes: [
      { height: box.heightCm, width: box.widthCm, length: box.lengthCm, weight: box.weightKg },
    ],
    options: {
      insurance_value: insuranceValueInReais(item.valueInCents),
      receipt: false,
      own_hand: false,
      reverse: false,
      non_commercial: true,
    },
  };
}

export function rejectionReasonOf(body: unknown): string {
  const rejection = rejectionSchema.safeParse(body);
  if (!rejection.success) return FALLBACK_REASON;
  const { message, error, errors } = rejection.data;
  const firstFieldError = Object.values(errors ?? {}).flat()[0];
  return firstFieldError ?? error ?? message ?? FALLBACK_REASON;
}

function agencyAddressOf(agency: z.infer<typeof agencySchema>): string {
  const { address, number, district } = agency.address ?? {};
  return [[address, number].filter(Boolean).join(', '), district].filter(Boolean).join(' - ');
}

export class MelhorEnvioLabels {
  constructor(
    private readonly client: MelhorEnvioClient,
    private readonly pause: Pause = sleep,
  ) {}

  async purchase(input: LabelPurchaseInput): Promise<PurchasedLabel> {
    const { id } = this.parse(cartSchema, await this.labelStep('/cart', cartBodyOf(input)));
    await this.labelStep('/shipment/checkout', { orders: [id] });
    return this.finish(id);
  }

  resume(labelId: string): Promise<PurchasedLabel> {
    return this.finish(labelId);
  }

  private async finish(id: string): Promise<PurchasedLabel> {
    try {
      this.ensureGenerated(id, await this.labelStep('/shipment/generate', { orders: [id] }));
      return await this.trackingOf(id);
    } catch (error) {
      throw new LabelPaidError(id, error instanceof Error ? error : new Error(String(error)));
    }
  }

  async printUrl(labelId: string): Promise<string> {
    const request = this.request('/shipment/print', { mode: 'public', orders: [labelId] });
    return this.parse(printSchema, await this.client.sendOk(request)).url;
  }

  async agencies({ carrier, city, state }: AgencyQuery): Promise<ShippingAgency[]> {
    const query = new URLSearchParams({
      company: String(COMPANY_ID[carrier]),
      country: 'BR',
      state,
      city,
    });
    const request: MelhorEnvioRequest = {
      path: `${API}/shipment/agencies?${query.toString()}`,
      failureMessage: LABEL_FAILURE_MESSAGE,
    };
    const agencies = this.parse(z.array(agencySchema), await this.client.sendOk(request));
    return agencies.map((agency) => ({
      id: agency.id,
      name: agency.name,
      address: agencyAddressOf(agency),
    }));
  }

  async cancel(labelId: string): Promise<LabelCancellation> {
    if (await this.isCanceled(labelId)) return 'CANCELED';
    if (!(await this.isCancellable(labelId))) return 'NOT_CANCELLABLE';
    const cancel = this.request('/shipment/cancel', {
      order: {
        id: labelId,
        reason_id: INTEGRATION_CANCEL_REASON_ID,
        description: CANCEL_DESCRIPTION,
      },
    });
    const reply = this.replyFor(canceledSchema, await this.client.sendOk(cancel), labelId);
    if (reply?.canceled) return 'CANCELED';
    throw melhorEnvioFailure('etiqueta não cancelada', cancel);
  }

  private async isCancellable(labelId: string): Promise<boolean> {
    const check = this.request('/shipment/cancellable', { orders: [labelId] });
    const reply = this.replyFor(cancellableSchema, await this.client.sendOk(check), labelId);
    return reply?.cancellable === true;
  }

  private async isCanceled(labelId: string): Promise<boolean> {
    const order = await this.client.sendOk({
      path: `${API}/orders/${labelId}`,
      failureMessage: LABEL_FAILURE_MESSAGE,
    });
    return this.parse(labelStatusSchema, order).status === CANCELED_STATUS;
  }

  private async labelStep(path: string, body: unknown): Promise<unknown> {
    const reply = await this.client.send(this.request(path, body));
    if (!reply.ok) throw this.failureOf(reply, path);
    return reply.body;
  }

  private failureOf(reply: MelhorEnvioReply, path: string): Error {
    const rejected = reply.status < 500 && !UNAUTHORIZED_STATUSES.includes(reply.status);
    if (rejected) return new ShippingLabelRejectedError(rejectionReasonOf(reply.body));
    return melhorEnvioFailure(
      'resposta de erro',
      { path, failureMessage: LABEL_FAILURE_MESSAGE },
      reply.status,
    );
  }

  private ensureGenerated(id: string, body: unknown): void {
    const generated = generatedLabelSchema.safeParse(this.parse(keyedRepliesSchema, body)[id]);
    if (generated.data?.status) return;
    throw new ShippingLabelRejectedError(generated.data?.message ?? FALLBACK_REASON);
  }

  private async trackingOf(id: string): Promise<PurchasedLabel> {
    const order = await this.generatedOrderOf(id);
    const trackingCode = order.tracking ?? order.self_tracking ?? null;
    return { labelId: id, trackingCode, trackingUrl: trackingCode && trackingUrlOf(trackingCode) };
  }

  private async generatedOrderOf(id: string, attempt = 1): Promise<GeneratedOrder> {
    const order = await this.orderOf(id);
    if (order.tracking || attempt >= TRACKING_ATTEMPTS) return order;
    await this.pause(TRACKING_RETRY_MS);
    return this.generatedOrderOf(id, attempt + 1);
  }

  private async orderOf(id: string): Promise<GeneratedOrder> {
    const order = await this.client.sendOk({
      path: `${API}/orders/${id}`,
      failureMessage: LABEL_FAILURE_MESSAGE,
    });
    return this.parse(orderSchema, order);
  }

  private request(path: string, body: unknown): MelhorEnvioRequest {
    return { path: `${API}${path}`, method: 'POST', body, failureMessage: LABEL_FAILURE_MESSAGE };
  }

  private replyFor<T>(schema: z.ZodType<T>, body: unknown, labelId: string): T | undefined {
    const reply = this.parse(keyedRepliesSchema, body)[labelId];
    return reply === undefined ? undefined : this.parse(schema, reply);
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw melhorEnvioFailure('formato inesperado', {
        path: API,
        failureMessage: LABEL_FAILURE_MESSAGE,
      });
    return parsed.data;
  }
}
