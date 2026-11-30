import type { PrismaClient } from '@/generated/prisma/client';
import type { UserStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

export interface Buyer {
  id: string;
  status: UserStatus;
  cpf: string | null;
  deletedAt: Date | null;
}

export interface BuyersRepository {
  findById(id: string): Promise<Buyer | null>;
  saveCpf(tx: Transaction, id: string, cpf: string): Promise<void>;
}

export class PrismaBuyersRepository implements BuyersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findById(id: string): Promise<Buyer | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: { id: true, status: true, cpf: true, deletedAt: true },
    });
  }

  async saveCpf(tx: Transaction, id: string, cpf: string): Promise<void> {
    await tx.user.update({ where: { id }, data: { cpf } });
  }
}
