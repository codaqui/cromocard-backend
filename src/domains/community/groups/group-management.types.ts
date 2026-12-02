import type { GroupAccessType, GroupStatus } from '@/generated/prisma/enums';

export interface ManagedGroup {
  id: string;
  name: string;
  description: string | null;
  coverImageUrl: string | null;
  accessType: GroupAccessType;
  status: GroupStatus;
  createdAt: Date;
}
