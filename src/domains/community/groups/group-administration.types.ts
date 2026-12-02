import type { MemberRole, RequestStatus } from '@/generated/prisma/enums';

export interface JoinRequestView {
  id: string;
  status: RequestStatus;
  createdAt: Date;
  reviewedAt: Date | null;
  user: {
    id: string;
    name: string;
    username: string | null;
    city: string | null;
    avatarUrl: string | null;
  };
}

export interface MemberView {
  userId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  role: MemberRole;
  joinedAt: Date;
}

export interface PinnedMessage {
  id: string;
  pinned: boolean;
  pinnedAt: Date | null;
  pinnedBy: { id: string; name: string } | null;
}

export interface PendingRequest {
  id: string;
  userId: string;
  status: RequestStatus;
}

export interface MemberSearch {
  groupId: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface PinChange {
  groupId: string;
  messageId: string;
  pinnedById: string | null;
  now: Date;
}

export type ReviewDecision = 'APPROVED' | 'REJECTED';
