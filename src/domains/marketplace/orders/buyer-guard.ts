import { UserStatus } from '@/generated/prisma/enums';

import type { Buyer, BuyersRepository } from './buyers.repository';
import { AccountInactiveError } from './orders.errors';

export class BuyerGuard {
  constructor(private readonly buyers: Pick<BuyersRepository, 'findById'>) {}

  async activeBuyer(id: string): Promise<Buyer> {
    const buyer = await this.buyers.findById(id);
    if (buyer?.status !== UserStatus.ACTIVE || buyer.deletedAt) throw new AccountInactiveError();
    return buyer;
  }
}
