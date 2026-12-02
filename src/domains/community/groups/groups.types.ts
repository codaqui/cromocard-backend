import type { GroupAccessType, MemberRole, RequestStatus } from '@/generated/prisma/enums';
import type { PaginationQuery } from '@/shared/utils/pagination';

export const GROUP_TABS = ['ALL', 'MINE', 'ADMIN'] as const;
export type GroupTab = (typeof GROUP_TABS)[number];

export const GROUP_SORTS = ['MOST_ACTIVE', 'NAME'] as const;
export type GroupSort = (typeof GROUP_SORTS)[number];

export interface GroupListCriteria extends PaginationQuery {
  userId: string;
  search?: string;
  tab: GroupTab;
  sort: GroupSort;
  activeSince: Date;
}

export interface MyJoinRequest {
  status: RequestStatus;
  createdAt: Date;
}

export interface GroupCard {
  id: string;
  name: string;
  description: string | null;
  coverImageUrl: string | null;
  accessType: GroupAccessType;
  memberCount: number;
  myRole: MemberRole | null;
  myJoinRequest: MyJoinRequest | null;
}

export interface GroupAdmin {
  id: string;
  name: string;
}

export interface GroupDetail extends GroupCard {
  createdAt: Date;
  admins: GroupAdmin[];
}

export interface VisibleGroup {
  id: string;
  name: string;
  accessType: GroupAccessType;
}

export interface MembershipRef {
  groupId: string;
  userId: string;
}

export type JoinResult =
  { groupId: string; result: 'MEMBER' } | { groupId: string; result: 'PENDING'; requestId: string };

export type GroupNotificationType =
  | 'GROUP_JOIN_REQUEST'
  | 'GROUP_JOIN_APPROVED'
  | 'GROUP_JOIN_REJECTED'
  | 'GROUP_MEMBER_REMOVED'
  | 'GROUP_MESSAGE_REPORTED';

export interface GroupNotification {
  userId: string;
  type: GroupNotificationType;
  title: string;
  message: string;
  referenceLink: string;
}
