import { AppError } from '@/shared/errors/app-error';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';

export class GroupNotFoundError extends NotFoundError {
  constructor() {
    super('Grupo não encontrado', 'GROUP_NOT_FOUND');
  }
}

export class AlreadyMemberError extends ConflictError {
  constructor() {
    super('Você já é membro deste grupo', 'ALREADY_MEMBER');
  }
}

export class JoinRequestPendingError extends ConflictError {
  constructor() {
    super('Sua solicitação de entrada já está aguardando aprovação', 'JOIN_REQUEST_PENDING');
  }
}

export class JoinRequestNotFoundError extends NotFoundError {
  constructor() {
    super('Solicitação de entrada não encontrada', 'JOIN_REQUEST_NOT_FOUND');
  }
}

export class JoinRequestAlreadyReviewedError extends ConflictError {
  constructor() {
    super('Esta solicitação já foi respondida', 'JOIN_REQUEST_ALREADY_REVIEWED');
  }
}

export class MemberNotFoundError extends NotFoundError {
  constructor() {
    super('Membro não encontrado neste grupo', 'MEMBER_NOT_FOUND');
  }
}

export class GroupMessageNotFoundError extends NotFoundError {
  constructor() {
    super('Mensagem não encontrada neste grupo', 'GROUP_MESSAGE_NOT_FOUND');
  }
}

export class CannotRemoveCreatorError extends BusinessRuleError {
  constructor() {
    super('O criador do grupo não pode ser removido', 'CANNOT_REMOVE_CREATOR');
  }
}

export class LastGroupAdminError extends BusinessRuleError {
  constructor() {
    super('O grupo precisa de pelo menos um administrador', 'LAST_GROUP_ADMIN');
  }
}

export class NotGroupMemberError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: 'NOT_GROUP_MEMBER',
      message: 'Só membros do grupo podem fazer isso',
    });
  }
}

export class NotGroupAdminError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: 'NOT_GROUP_ADMIN',
      message: 'Só administradores do grupo podem fazer isso',
    });
  }
}
