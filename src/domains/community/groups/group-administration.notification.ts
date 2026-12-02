import type { ReviewDecision } from './group-administration.types';
import type { GroupNotification, VisibleGroup } from './groups.types';

type GroupRef = Pick<VisibleGroup, 'id' | 'name'>;

const REVIEW_TEXTS: Record<ReviewDecision, Pick<GroupNotification, 'type' | 'title'>> = {
  APPROVED: { type: 'GROUP_JOIN_APPROVED', title: 'Solicitação aprovada' },
  REJECTED: { type: 'GROUP_JOIN_REJECTED', title: 'Solicitação recusada' },
};

export function joinReviewNotification(
  group: GroupRef,
  userId: string,
  decision: ReviewDecision,
): GroupNotification {
  const verb = decision === 'APPROVED' ? 'aprovada' : 'recusada';
  return {
    userId,
    ...REVIEW_TEXTS[decision],
    message: `Sua solicitação para entrar no grupo ${group.name} foi ${verb}.`,
    referenceLink: `/comunidades/${group.id}`,
  };
}

export function memberRemovedNotification(group: GroupRef, userId: string): GroupNotification {
  return {
    userId,
    type: 'GROUP_MEMBER_REMOVED',
    title: 'Você saiu de um grupo',
    message: `Um administrador removeu você do grupo ${group.name}.`,
    referenceLink: '/comunidades',
  };
}
