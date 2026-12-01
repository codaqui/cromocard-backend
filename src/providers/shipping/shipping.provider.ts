export interface ShippingPackage {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightKg: number;
}

export interface ShippingQuoteInput {
  fromZipCode: string;
  toZipCode: string;
  package: ShippingPackage;
  declaredValueInCents: number;
}

export type Carrier = 'Correios' | 'Jadlog';

export interface ShippingOption {
  serviceId: string;
  carrier: Carrier;
  service: string;
  priceInCents: number;
  deliveryDays: number;
}

export interface ShippingAddress {
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
}

export interface ShippingParty {
  name: string;
  document: string;
  phone: string;
  email: string;
  address: ShippingAddress;
}

export interface DeclaredItem {
  name: string;
  valueInCents: number;
}

export interface LabelPurchaseInput {
  serviceId: string;
  agencyId?: string;
  from: ShippingParty;
  to: ShippingParty;
  package: ShippingPackage;
  item: DeclaredItem;
}

export interface PurchasedLabel {
  labelId: string;
  trackingCode: string | null;
  trackingUrl: string | null;
}

export interface AgencyQuery {
  carrier: Carrier;
  city: string;
  state: string;
}

export interface ShippingAgency {
  id: string;
  name: string;
  address: string;
}

export interface ShipmentPosted {
  type: 'posted';
  labelId: string;
  at: Date;
  trackingCode: string | null;
}

export interface ShipmentDelivered {
  type: 'delivered';
  labelId: string;
  at: Date;
}

export interface ShipmentIgnored {
  type: 'ignored';
  event: string;
  labelId: string;
}

export type ShipmentUpdate = ShipmentPosted | ShipmentDelivered;

export type ShipmentEvent = ShipmentUpdate | ShipmentIgnored;

export type LabelCancellation = 'CANCELED' | 'NOT_CANCELLABLE';

export interface ShippingQuoteProvider {
  quote(input: ShippingQuoteInput): Promise<ShippingOption[]>;
}

export interface ShippingLabelProvider {
  purchaseLabel(input: LabelPurchaseInput): Promise<PurchasedLabel>;
  resumeLabel(labelId: string): Promise<PurchasedLabel>;
  labelPrintUrl(labelId: string): Promise<string>;
  agencies(query: AgencyQuery): Promise<ShippingAgency[]>;
  parseShipmentEvent(rawBody: Buffer, signature: string | undefined): ShipmentEvent | null;
  /** Cancela a etiqueta ainda não postada; a já postada volta `NOT_CANCELLABLE`. */
  cancelLabel(labelId: string): Promise<LabelCancellation>;
}

export type ShippingProvider = ShippingQuoteProvider & ShippingLabelProvider;
