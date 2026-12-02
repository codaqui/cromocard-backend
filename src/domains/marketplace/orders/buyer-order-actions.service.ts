import type { OrderDetail } from './buyer-order.view';
import type { BuyerOrdersRepository } from './buyer-orders.repository';
import type { BuyerOrdersService } from './buyer-orders.service';
import { InvalidOrderStatusError, ProblemAlreadyReportedError } from './orders.errors';
import type { PaymentReleaseService } from './payment-release.service';

export const PROBLEM_REFUSED_MESSAGE = 'Não é possível relatar problema neste pedido.';

export interface BuyerOrderActionsDeps {
  orders: Pick<BuyerOrdersService, 'findDetail'>;
  repository: Pick<BuyerOrdersRepository, 'reportProblem'>;
  releases: Pick<PaymentReleaseService, 'release'>;
  now: () => Date;
}

export class BuyerOrderActionsService {
  constructor(private readonly deps: BuyerOrderActionsDeps) {}

  async confirmReceipt(orderId: string, buyerId: string): Promise<OrderDetail> {
    await this.deps.orders.findDetail(orderId, buyerId);
    await this.deps.releases.release(orderId);
    return this.deps.orders.findDetail(orderId, buyerId);
  }

  async reportProblem(orderId: string, buyerId: string, description: string): Promise<OrderDetail> {
    const reportedAt = this.deps.now();
    const report = { orderId, buyerId, description, reportedAt };
    if (!(await this.deps.repository.reportProblem(report))) await this.refuse(orderId, buyerId);
    return this.deps.orders.findDetail(orderId, buyerId);
  }

  private async refuse(orderId: string, buyerId: string): Promise<never> {
    const order = await this.deps.orders.findDetail(orderId, buyerId);
    if (order.problemReportedAt) throw new ProblemAlreadyReportedError();
    throw new InvalidOrderStatusError(PROBLEM_REFUSED_MESSAGE);
  }
}
