import { calculatePlatformFee, toCents } from '@/domains/marketplace/shared/platform-fee';
import { OrderStatus, StripeAccountStatus } from '@/generated/prisma/enums';
import { afterCommit, type Transaction, type TransactionRunner } from '@/lib/transaction';
import type { MailProvider } from '@/providers/mail/mail.provider';
import { paymentReleasedMail } from '@/providers/mail/templates/payment-released.mail';
import { PaymentProviderError } from '@/providers/payment/payment.errors';
import { STRIPE_TIMEOUT_MS } from '@/providers/payment/payment.factory';
import type {
  CreatedTransfer,
  CreateTransferInput,
  PaymentProvider,
} from '@/providers/payment/payment.provider';
import { AppError } from '@/shared/errors/app-error';

import { formatOrderCode } from './order-code';
import { isReleaseDue } from './order-release';
import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  PaymentChargeMissingError,
  SellerAccountNotReadyError,
} from './orders.errors';
import type { PaymentReleaseRepository, ReleaseOrderRecord } from './payment-release.repository';

export const RELEASE_TRANSACTION_TIMEOUT_MS = STRIPE_TIMEOUT_MS * 3;

export interface ReleaseLogger {
  info(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface PaymentReleaseDeps {
  repository: PaymentReleaseRepository;
  payments: Pick<PaymentProvider, 'createTransfer'>;
  transaction: TransactionRunner;
  mail: MailProvider;
  sellerOrdersUrl: string;
  releaseDays: number;
  logger: ReleaseLogger;
  now: () => Date;
}

export interface ReleasedPayment {
  orderId: string;
  transferId: string;
  platformFee: string;
  netAmount: string;
}

export interface ReleaseOptions {
  /** Roda dentro da transação travada, depois de gravar o COMPLETED; uma falha desfaz a gravação. */
  onReleased?: (tx: Transaction, released: ReleasedPayment) => Promise<void>;
}

export type ReleaseResult = 'released' | 'failed' | 'skipped';

export type ReleaseSummary = Record<ReleaseResult, number>;

type ReleaseOutcome = { result: 'released' | 'skipped' } | { result: 'failed'; error: unknown };

/** Devolve o pedido a liberar, ou `null` para pular. A liberação manual lança em vez de pular. */
type Eligibility = (order: ReleaseOrderRecord | null) => ReleaseOrderRecord | null;

interface ReleaseAmounts {
  itemsAmount: string;
  platformFee: string;
  netAmount: string;
}

type TransferTarget = Pick<CreateTransferInput, 'destinationAccountId' | 'sourceChargeId'>;

const RELEASED: ReleaseOutcome = { result: 'released' };
const SKIPPED: ReleaseOutcome = { result: 'skipped' };
const failed = (error: unknown): ReleaseOutcome => ({ result: 'failed', error });

function releasableOrThrow(order: ReleaseOrderRecord | null): ReleaseOrderRecord {
  if (!order) throw new OrderNotFoundError();
  if (order.status !== OrderStatus.DELIVERED || order.stripeTransferId) {
    throw new InvalidOrderStatusError();
  }
  return order;
}

function transferTargetOf({ seller, payment }: ReleaseOrderRecord): TransferTarget | AppError {
  const ready = seller.stripeAccountStatus === StripeAccountStatus.READY;
  const destinationAccountId = ready ? seller.stripeAccountId : null;
  if (!destinationAccountId) return new SellerAccountNotReadyError();
  if (!payment?.chargeId) return new PaymentChargeMissingError();
  return { destinationAccountId, sourceChargeId: payment.chargeId };
}

function amountsOf({ itemsAmount }: ReleaseOrderRecord): ReleaseAmounts {
  const price = itemsAmount.toFixed(2);
  return { itemsAmount: price, ...calculatePlatformFee(price) };
}

function asProviderFailure(error: unknown): PaymentProviderError {
  if (error instanceof PaymentProviderError) return error;
  throw error;
}

export class PaymentReleaseService {
  constructor(private readonly deps: PaymentReleaseDeps) {}

  async release(orderId: string, options: ReleaseOptions = {}): Promise<void> {
    const outcome = await this.releaseInTransaction(orderId, releasableOrThrow, options);
    this.logOutcome(orderId, outcome);
    if (outcome.result === 'failed') throw outcome.error;
  }

  async releaseDue(): Promise<ReleaseSummary> {
    const now = this.deps.now();
    const summary: ReleaseSummary = { released: 0, failed: 0, skipped: 0 };
    const ids = await this.deps.repository.findDueIds(now, this.deps.releaseDays);
    for (const orderId of ids) {
      const result = await this.releaseIfDue(orderId, now);
      summary[result] += 1;
    }
    return summary;
  }

  private async releaseIfDue(orderId: string, now: Date): Promise<ReleaseResult> {
    const isDue: Eligibility = (order) =>
      order && isReleaseDue(order, now, this.deps.releaseDays) ? order : null;
    const outcome = await this.releaseInTransaction(orderId, isDue).catch(failed);
    this.logOutcome(orderId, outcome);
    return outcome.result;
  }

  private releaseInTransaction(
    orderId: string,
    accepts: Eligibility,
    options: ReleaseOptions = {},
  ): Promise<ReleaseOutcome> {
    return this.deps.transaction(
      async (tx) => {
        const order = await this.deps.repository.lockForRelease(tx, orderId);
        const eligible = accepts(order);
        return eligible ? this.transfer(tx, eligible, options) : SKIPPED;
      },
      { timeout: RELEASE_TRANSACTION_TIMEOUT_MS },
    );
  }

  private async transfer(
    tx: Transaction,
    order: ReleaseOrderRecord,
    { onReleased }: ReleaseOptions,
  ): Promise<ReleaseOutcome> {
    const target = transferTargetOf(order);
    if (target instanceof AppError) return this.fail(tx, order.id, target);
    const amounts = amountsOf(order);
    const transfer = await this.requestTransfer(order.id, target, amounts);
    if (transfer instanceof PaymentProviderError) return this.fail(tx, order.id, transfer);
    const { transferId } = transfer;
    const { platformFee, netAmount } = amounts;
    await this.deps.repository.markReleased(tx, {
      orderId: order.id,
      transferId,
      platformFee,
      releasedAt: this.deps.now(),
    });
    await onReleased?.(tx, { orderId: order.id, transferId, platformFee, netAmount });
    afterCommit(tx, () => void this.notifySeller(order, amounts));
    return RELEASED;
  }

  private requestTransfer(
    orderId: string,
    target: TransferTarget,
    { netAmount }: ReleaseAmounts,
  ): Promise<CreatedTransfer | PaymentProviderError> {
    const amountInCents = Number(toCents(netAmount));
    return this.deps.payments
      .createTransfer({ orderId, amountInCents, ...target })
      .catch(asProviderFailure);
  }

  private async fail(tx: Transaction, orderId: string, error: AppError): Promise<ReleaseOutcome> {
    await this.deps.repository.markReleaseFailed(tx, orderId, this.deps.now());
    return failed(error);
  }

  private logOutcome(orderId: string, outcome: ReleaseOutcome): void {
    const message = 'Liberação do pagamento ao vendedor';
    if (outcome.result === 'failed') {
      this.deps.logger.error({ orderId, outcome: outcome.result, err: outcome.error }, message);
      return;
    }
    this.deps.logger.info({ orderId, outcome: outcome.result }, message);
  }

  private notifySeller(order: ReleaseOrderRecord, amounts: ReleaseAmounts): Promise<void> {
    const message = paymentReleasedMail({
      to: order.seller.email,
      name: order.seller.name,
      cardName: order.listing.card.name,
      orderCode: formatOrderCode(order.code),
      link: this.deps.sellerOrdersUrl,
      ...amounts,
    });
    return this.deps.mail.send(message).catch((error: unknown) => {
      this.deps.logger.error({ err: error, orderId: order.id }, 'Falha ao avisar o vendedor');
    });
  }
}
