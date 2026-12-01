import type { GroupNotification } from './groups.types';

import type { VisibleGroup } from './groups.types';

export function groupJoinRequestNotification(
  group: Pick<VisibleGroup, 'id' | 'name'>,
  adminId: string,
): GroupNotification {
  return {
    userId: adminId,
    type: 'GROUP_JOIN_REQUEST',
    title: 'Nova solicitação de entrada',
    message: `Um usuário pediu para entrar no grupo ${group.name}.`,
    referenceLink: `/comunidades/${group.id}/administrar`,
  };
}
