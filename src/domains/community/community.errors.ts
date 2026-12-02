import { AppError } from '@/shared/errors/app-error';
import { NotFoundError } from '@/shared/errors/http-errors';

export class GroupNotFoundError extends NotFoundError {
  constructor() {
    super('Grupo não encontrado', 'GROUP_NOT_FOUND');
  }
}

export class NotGroupMemberError extends AppError {
  constructor() {
    super({ statusCode: 403, code: 'NOT_GROUP_MEMBER', message: 'Você não é membro deste grupo' });
  }
}
