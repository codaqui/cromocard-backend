import type { LabelPurchaseInput, ShippingParty } from './shipping.provider';

export const sellerParty: ShippingParty = {
  name: 'Elisa Martins',
  document: '377.236.142-09',
  phone: '(21) 98765-4321',
  email: 'elisa@cromocard.dev',
  address: {
    zipCode: '20040-020',
    street: 'Avenida Rio Branco',
    number: '156',
    complement: null,
    neighborhood: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
  },
};

export const buyerParty: ShippingParty = {
  name: 'Ana Beatriz Lima',
  document: '946.709.282-44',
  phone: '(11) 91234-5678',
  email: 'ana@cromocard.dev',
  address: {
    zipCode: '01304-001',
    street: 'Rua Augusta',
    number: '1200',
    complement: 'Apto 81',
    neighborhood: 'Consolação',
    city: 'São Paulo',
    state: 'SP',
  },
};

export const labelInput = (overrides: Partial<LabelPurchaseInput> = {}): LabelPurchaseInput => ({
  serviceId: '2',
  from: sellerParty,
  to: buyerParty,
  package: { heightCm: 2, widthCm: 11, lengthCm: 16, weightKg: 0.1 },
  item: { name: 'Charizard VMAX #SV107', valueInCents: 175000 },
  ...overrides,
});
