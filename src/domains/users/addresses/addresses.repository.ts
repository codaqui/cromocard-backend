import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { notDeleted, softDeleteData } from '@/shared/utils/soft-delete';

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

export type AddressData = Omit<Address, 'id'>;

export type AddressChanges = Partial<AddressData>;

export interface AddressesRepository {
  listByUser(userId: string): Promise<Address[]>;
  findOwned(userId: string, id: string): Promise<Address | null>;
  create(userId: string, data: AddressData): Promise<Address>;
  update(userId: string, id: string, changes: AddressChanges): Promise<Address>;
  replace(userId: string, id: string, data: AddressData): Promise<Address>;
  setPrimary(userId: string, id: string): Promise<void>;
  softDelete(id: string): Promise<void>;
  isUsedByOrder(id: string): Promise<boolean>;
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

  async create(userId: string, data: AddressData): Promise<Address> {
    const create = this.prisma.address.create({ data: { ...data, userId }, select: addressSelect });
    const [, address] = await this.prisma.$transaction([
      this.clearPrimaryWhen(userId, data.isPrimary),
      create,
    ]);
    return address;
  }

  async update(userId: string, id: string, changes: AddressChanges): Promise<Address> {
    const update = this.prisma.address.update({
      where: { id },
      data: changes,
      select: addressSelect,
    });
    const [, address] = await this.prisma.$transaction([
      this.clearPrimaryWhen(userId, changes.isPrimary),
      update,
    ]);
    return address;
  }

  async replace(userId: string, id: string, data: AddressData): Promise<Address> {
    const [, , address] = await this.prisma.$transaction([
      this.prisma.address.update({ where: { id }, data: softDeleteData() }),
      this.clearPrimaryWhen(userId, data.isPrimary),
      this.prisma.address.create({ data: { ...data, userId }, select: addressSelect }),
    ]);
    return address;
  }

  async setPrimary(userId: string, id: string): Promise<void> {
    await this.prisma.$transaction([
      this.clearPrimaryWhen(userId, true),
      this.prisma.address.update({ where: { id }, data: { isPrimary: true } }),
    ]);
  }

  async softDelete(id: string): Promise<void> {
    await this.prisma.address.update({
      where: { id },
      data: { ...softDeleteData(), isPrimary: false },
    });
  }

  async isUsedByOrder(id: string): Promise<boolean> {
    return (await this.prisma.order.count({ where: { shippingAddressId: id } })) > 0;
  }

  private clearPrimaryWhen(userId: string, isPrimary: boolean | undefined) {
    const where = isPrimary ? { userId, isPrimary: true } : { id: { in: [] } };
    return this.prisma.address.updateMany({ where, data: { isPrimary: false } });
  }
}
