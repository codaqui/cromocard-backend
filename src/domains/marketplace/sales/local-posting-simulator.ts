import type { ShipmentUpdate } from '@/providers/shipping/shipping.provider';

export interface LocalShipmentDelays {
  postingMs: number;
  deliveryMs: number;
}

export const LOCAL_SHIPMENT_DELAYS: LocalShipmentDelays = { postingMs: 5000, deliveryMs: 5000 };

export interface ShipmentEventApplier {
  apply(event: ShipmentUpdate): Promise<void>;
}

export interface SimulationLogger {
  error(details: object, message: string): void;
}

export interface ShippingRuntime {
  SHIPPING_DRIVER: string;
  NODE_ENV: string;
}

function applyLater(
  events: ShipmentEventApplier,
  eventOf: () => ShipmentUpdate,
  delayMs: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      events.apply(eventOf()).then(resolve, reject);
    }, delayMs);
  });
}

export function simulateLocalShipment(
  events: ShipmentEventApplier,
  logger: SimulationLogger,
  delays = LOCAL_SHIPMENT_DELAYS,
) {
  return (labelId: string): void => {
    const posted = (): ShipmentUpdate => ({
      type: 'posted',
      labelId,
      at: new Date(),
      trackingCode: null,
    });
    const delivered = (): ShipmentUpdate => ({ type: 'delivered', labelId, at: new Date() });
    applyLater(events, posted, delays.postingMs)
      .then(() => applyLater(events, delivered, delays.deliveryMs))
      .catch((error: unknown) => {
        logger.error({ err: error, labelId }, 'Falha na simulação local do frete');
      });
  };
}

export function localShipmentFor(
  runtime: ShippingRuntime,
  events: ShipmentEventApplier,
  logger: SimulationLogger,
) {
  const simulates = runtime.SHIPPING_DRIVER === 'fake' && runtime.NODE_ENV === 'development';
  return simulates ? simulateLocalShipment(events, logger) : undefined;
}
