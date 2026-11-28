import type { Prisma } from '@/generated/prisma/client';
import type { UserRole } from '@/generated/prisma/enums';
import { signAccessToken } from '@/lib/jwt';
import { prisma } from '@/lib/prisma';

export interface TestUser {
  id: string;
  token: string;
}

export interface TestAddress {
  zipCode?: string;
  isPrimary?: boolean;
  label?: string;
}

type ListingData = Partial<Prisma.ListingUncheckedCreateInput>;

export class MarketplaceFixtures {
  private readonly userIds: string[] = [];
  private cardId = '';
  private conditionId = '';

  constructor(private readonly marker: string) {}

  async setup(): Promise<void> {
    const card = await prisma.card.create({
      data: {
        name: `${this.marker} Lionel Messi`,
        number: '10',
        frontImageUrl: 'https://cdn/messi.png',
      },
    });
    const condition = await prisma.cardCondition.create({
      data: { name: `${this.marker}-bom`, sortOrder: 99 },
    });
    this.cardId = card.id;
    this.conditionId = condition.id;
  }

  get card(): string {
    return this.cardId;
  }

  emailOf(key: string): string {
    return `${this.marker}-${key}@cromocard.dev`;
  }

  async createUser(
    key: string,
    role: UserRole = 'CUSTOMER',
    data: Partial<Prisma.UserCreateInput> = {},
  ) {
    const user = await prisma.user.create({
      data: {
        name: `${this.marker} ${key}`,
        email: this.emailOf(key),
        username: `${this.marker}_${key}`.slice(0, 30),
        role,
        ...data,
      },
    });
    this.userIds.push(user.id);
    return { id: user.id, token: signAccessToken({ id: user.id, role }) };
  }

  async createAddress(
    user: TestUser,
    { zipCode = '01310-100', isPrimary = true, label = 'Casa' }: TestAddress = {},
  ) {
    const address = await prisma.address.create({
      data: {
        userId: user.id,
        label,
        zipCode,
        street: 'Avenida Paulista',
        number: '1000',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        isPrimary,
      },
    });
    return address.id;
  }

  async createListing(seller: TestUser, data: ListingData = {}) {
    const listing = await prisma.listing.create({
      data: {
        cardId: this.cardId,
        conditionId: this.conditionId,
        sellerId: seller.id,
        price: '1750.00',
        ...data,
      },
    });
    return listing.id;
  }

  async cleanup(): Promise<void> {
    const users = { in: this.userIds };
    const orders = { OR: [{ buyerId: users }, { sellerId: users }] };
    await prisma.payment.deleteMany({ where: { order: orders } });
    await prisma.order.deleteMany({ where: orders });
    await prisma.listing.deleteMany({ where: { sellerId: users } });
    await prisma.address.deleteMany({ where: { userId: users } });
    await prisma.user.deleteMany({ where: { id: users } });
    await prisma.card.deleteMany({ where: { id: this.cardId } });
    await prisma.cardCondition.deleteMany({ where: { id: this.conditionId } });
  }
}
