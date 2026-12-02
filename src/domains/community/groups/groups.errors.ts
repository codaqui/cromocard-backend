import { AppError } from '@/shared/errors/app-error';
import { ConflictError, NotFoundError } from '@/shared/errors/http-errors';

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
