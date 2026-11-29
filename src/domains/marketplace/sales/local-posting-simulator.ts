import type { PostingNotice } from './shipping-posting.service';

export const LOCAL_POSTING_DELAY_MS = 5000;

export interface PostingApplier {
  apply(posting: PostingNotice): Promise<void>;
}

export interface ShippingRuntime {
  SHIPPING_DRIVER: string;
  NODE_ENV: string;
}

export function simulateLocalPosting(applier: PostingApplier, delayMs = LOCAL_POSTING_DELAY_MS) {
  return (labelId: string): void => {
    setTimeout(() => {
      void applier.apply({ labelId, postedAt: new Date(), trackingCode: null });
    }, delayMs);
  };
}

export function localPostingFor(runtime: ShippingRuntime, applier: PostingApplier) {
  const simulates = runtime.SHIPPING_DRIVER === 'fake' && runtime.NODE_ENV === 'development';
  return simulates ? simulateLocalPosting(applier) : undefined;
}
