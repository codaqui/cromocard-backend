import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { CreateAddressInput } from './addresses.validator';

export const addressSelect = {
  id: true,
  label: true,
  zipCode: true,
  street: true,
  number: true,
  complement: true,
  neighborhood: true,
  city: true,
  state: true,
  isPrimary: true,
} satisfies Prisma.AddressSelect;

export type Address = Prisma.AddressGetPayload<{ select: typeof addressSelect }>;

export interface AddressesRepository {
  listByUser(userId: string): Promise<Address[]>;
  findOwned(userId: string, id: string): Promise<Address | null>;
  create(userId: string, input: CreateAddressInput & { isPrimary: boolean }): Promise<Address>;
}

export class PrismaAddressesRepository implements AddressesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listByUser(userId: string): Promise<Address[]> {
    return this.prisma.address.findMany({
      where: { userId, ...notDeleted },
      select: addressSelect,
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
  }

  findOwned(userId: string, id: string): Promise<Address | null> {
    return this.prisma.address.findFirst({
      where: { id, userId, ...notDeleted },
      select: addressSelect,
    });
  }

  create(userId: string, input: CreateAddressInput & { isPrimary: boolean }): Promise<Address> {
    return this.prisma.address.create({ data: { ...input, userId }, select: addressSelect });
  }
}
