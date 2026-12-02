import type { Prisma } from '@/generated/prisma/client';
import type { ShippingAddress, ShippingParty } from '@/providers/shipping/shipping.provider';
import { notDeleted } from '@/shared/utils/soft-delete';

export type SenderField = 'cpf' | 'phone' | 'address';

export const senderSelect = {
  name: true,
  email: true,
  cpf: true,
  phone: true,
  addresses: {
    where: { isPrimary: true, ...notDeleted },
    select: {
      zipCode: true,
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
    },
    take: 1,
  },
  sellerVerification: { select: { responsibleCpf: true, responsiblePhone: true } },
} satisfies Prisma.UserSelect;

export type SenderRecord = Prisma.UserGetPayload<{ select: typeof senderSelect }>;

export interface SenderData {
  party: ShippingParty | null;
  address: ShippingAddress | null;
  missing: SenderField[];
}

const present = (value: string | null | undefined) => (value?.trim() ? value : null);

export function senderOf(seller: SenderRecord): SenderData {
  const document = present(seller.sellerVerification?.responsibleCpf) ?? present(seller.cpf);
  const phone = present(seller.phone) ?? present(seller.sellerVerification?.responsiblePhone);
  const address = seller.addresses[0] ?? null;
  const fields: [SenderField, unknown][] = [
    ['cpf', document],
    ['phone', phone],
    ['address', address],
  ];
  const missing = fields.filter(([, value]) => !value).map(([field]) => field);
  const party =
    document && phone && address
      ? { name: seller.name, document, phone, email: seller.email, address }
      : null;
  return { party, address, missing };
}
