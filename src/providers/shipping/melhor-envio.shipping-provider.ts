import { MelhorEnvioClient, type MelhorEnvioConfig } from './melhor-envio.client';
import { MelhorEnvioLabels } from './melhor-envio.labels';
import { quoteWithMelhorEnvio } from './melhor-envio.quote';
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

export { MELHOR_ENVIO_TIMEOUT_MS as SHIPPING_QUOTE_TIMEOUT_MS } from './melhor-envio.client';
export type { MelhorEnvioConfig } from './melhor-envio.client';

export class MelhorEnvioShippingProvider implements ShippingProvider {
  private readonly client: MelhorEnvioClient;
  private readonly labels: MelhorEnvioLabels;

  constructor(private readonly config: MelhorEnvioConfig) {
    this.client = new MelhorEnvioClient(config);
    this.labels = new MelhorEnvioLabels(this.client, config.pause);
  }

  quote(input: ShippingQuoteInput): Promise<ShippingOption[]> {
    return quoteWithMelhorEnvio(this.client, input);
  }

  purchaseLabel(input: LabelPurchaseInput): Promise<PurchasedLabel> {
    return this.labels.purchase(input);
  }

  resumeLabel(labelId: string): Promise<PurchasedLabel> {
    return this.labels.resume(labelId);
  }

  labelPrintUrl(labelId: string): Promise<string> {
    return this.labels.printUrl(labelId);
  }

  agencies(query: AgencyQuery): Promise<ShippingAgency[]> {
    return this.labels.agencies(query);
  }

  parseShipmentEvent(rawBody: Buffer, signature: string | undefined): ShipmentEvent | null {
    return shipmentEventFromSignedBody(rawBody, signature, this.config.webhookSecret);
  }

  cancelLabel(labelId: string): Promise<LabelCancellation> {
    return this.labels.cancel(labelId);
  }
}
