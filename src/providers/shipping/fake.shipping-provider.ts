import {
  LABEL_FAILURE_MESSAGE,
  LabelPaidError,
  ShippingLabelRejectedError,
  ShippingProviderError,
} from './shipping.errors';
import { shipmentEventFromSignedBody } from './shipping-webhook';
import type {
  AgencyQuery,
  LabelCancellation,
  LabelPurchaseInput,
  PurchasedLabel,
  ShipmentEvent,
  ShippingAgency,
  ShippingOption,
  ShippingProvider,
  ShippingQuoteInput,
} from './shipping.provider';
import { trackingUrlOf } from './tracking-url';
import { digitsOfZipCode } from './zip-code';

export const FAKE_ZIP_CODE_WITHOUT_SHIPPING = '69900000';
export const FAKE_ZIP_CODE_LABEL_REJECTED = '69900001';
export const FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED = '69900002';
export const FAKE_ZIP_CODE_LABEL_PAID_THEN_REJECTED = '69900003';
export const FAKE_LABEL_REJECTION = 'A transportadora não atende o CEP de destino.';
export const FAKE_AGENCY_REQUIRED = 'Informe a agência de postagem da Jadlog.';
export const FAKE_CITY_WITHOUT_AGENCY = 'Boa Vista';
export const FAKE_JADLOG_SERVICE_ID = '3';
export const FAKE_WEBHOOK_SECRET = 'fake-shipping-webhook-secret';
export const FAKE_POSTED_LABEL_SUFFIX = '-postada';
export const FAKE_OFFLINE_LABEL_SUFFIX = '-fora-do-ar';

const FAKE_OPTIONS: readonly ShippingOption[] = [
  {
    serviceId: FAKE_JADLOG_SERVICE_ID,
    carrier: 'Jadlog',
    service: '.Package',
    priceInCents: 1980,
    deliveryDays: 5,
  },
  { serviceId: '1', carrier: 'Correios', service: 'PAC', priceInCents: 2290, deliveryDays: 6 },
  { serviceId: '2', carrier: 'Correios', service: 'SEDEX', priceInCents: 3840, deliveryDays: 2 },
];

export interface FakeShippingConfig {
  printBaseUrl?: string;
  webhookSecret?: string;
}

function rejectionOf({ serviceId, agencyId, to }: LabelPurchaseInput): string | null {
  if (digitsOfZipCode(to.address.zipCode) === FAKE_ZIP_CODE_LABEL_REJECTED)
    return FAKE_LABEL_REJECTION;
  if (serviceId === FAKE_JADLOG_SERVICE_ID && !agencyId) return FAKE_AGENCY_REQUIRED;
  return null;
}

function paidLabelFailureOf({ to }: LabelPurchaseInput): Error | null {
  const zipCode = digitsOfZipCode(to.address.zipCode);
  if (zipCode === FAKE_ZIP_CODE_LABEL_PAID_THEN_FAILED)
    return new ShippingProviderError(LABEL_FAILURE_MESSAGE);
  if (zipCode === FAKE_ZIP_CODE_LABEL_PAID_THEN_REJECTED)
    return new ShippingLabelRejectedError(FAKE_LABEL_REJECTION);
  return null;
}

export class FakeShippingProvider implements ShippingProvider {
  private purchased = 0;

  constructor(private readonly config: FakeShippingConfig = {}) {}

  quote({ toZipCode }: ShippingQuoteInput): Promise<ShippingOption[]> {
    const withoutShipping = digitsOfZipCode(toZipCode) === FAKE_ZIP_CODE_WITHOUT_SHIPPING;
    return Promise.resolve(withoutShipping ? [] : FAKE_OPTIONS.map((option) => ({ ...option })));
  }

  purchaseLabel(input: LabelPurchaseInput): Promise<PurchasedLabel> {
    const rejection = rejectionOf(input);
    if (rejection) return Promise.reject(new ShippingLabelRejectedError(rejection));
    this.purchased += 1;
    const sequence = `${Date.now().toString(36)}${this.purchased}`;
    const trackingCode = `FK${sequence.toUpperCase()}BR`;
    const failure = paidLabelFailureOf(input);
    if (failure) return Promise.reject(new LabelPaidError(`fake-${sequence}`, failure));
    return Promise.resolve({
      labelId: `fake-${sequence}`,
      trackingCode,
      trackingUrl: trackingUrlOf(trackingCode),
    });
  }

  resumeLabel(labelId: string): Promise<PurchasedLabel> {
    const trackingCode = `FK${labelId.replace(/^fake-/, '').toUpperCase()}BR`;
    return Promise.resolve({ labelId, trackingCode, trackingUrl: trackingUrlOf(trackingCode) });
  }

  labelPrintUrl(labelId: string): Promise<string> {
    const base = this.config.printBaseUrl ?? 'http://localhost:3000/api/v1/shipping/fake-labels';
    return Promise.resolve(`${base}/${encodeURIComponent(labelId)}`);
  }

  agencies({ city }: AgencyQuery): Promise<ShippingAgency[]> {
    if (city === FAKE_CITY_WITHOUT_AGENCY) return Promise.resolve([]);
    return Promise.resolve([
      { id: '101', name: `Jadlog ${city} Centro`, address: 'Rua das Flores, 120 - Centro' },
      { id: '102', name: `Jadlog ${city} Norte`, address: 'Avenida Brasil, 4500 - Jardim' },
    ]);
  }

  parseShipmentEvent(rawBody: Buffer, signature: string | undefined): ShipmentEvent | null {
    return shipmentEventFromSignedBody(
      rawBody,
      signature,
      this.config.webhookSecret ?? FAKE_WEBHOOK_SECRET,
    );
  }

  cancelLabel(labelId: string): Promise<LabelCancellation> {
    if (labelId.endsWith(FAKE_OFFLINE_LABEL_SUFFIX)) {
      return Promise.reject(new ShippingProviderError(LABEL_FAILURE_MESSAGE));
    }
    return Promise.resolve(
      labelId.endsWith(FAKE_POSTED_LABEL_SUFFIX) ? 'NOT_CANCELLABLE' : 'CANCELED',
    );
  }
}
