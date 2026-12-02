import type { Prisma } from '@/generated/prisma/client';

export const userProfileSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  suspendedUntil: true,
  emailVerified: true,
  createdAt: true,
  username: true,
  phone: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;
