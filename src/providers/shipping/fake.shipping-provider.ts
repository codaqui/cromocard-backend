import type { ShippingOption, ShippingProvider, ShippingQuoteInput } from './shipping.provider';
import { digitsOfZipCode } from './zip-code';

export const FAKE_ZIP_CODE_WITHOUT_SHIPPING = '69900000';

const FAKE_OPTIONS: readonly ShippingOption[] = [
  { serviceId: '3', carrier: 'Jadlog', service: '.Package', priceInCents: 1980, deliveryDays: 5 },
  { serviceId: '1', carrier: 'Correios', service: 'PAC', priceInCents: 2290, deliveryDays: 6 },
  { serviceId: '2', carrier: 'Correios', service: 'SEDEX', priceInCents: 3840, deliveryDays: 2 },
];

export class FakeShippingProvider implements ShippingProvider {
  quote({ toZipCode }: ShippingQuoteInput): Promise<ShippingOption[]> {
    const withoutShipping = digitsOfZipCode(toZipCode) === FAKE_ZIP_CODE_WITHOUT_SHIPPING;
    return Promise.resolve(withoutShipping ? [] : FAKE_OPTIONS.map((option) => ({ ...option })));
  }
}
