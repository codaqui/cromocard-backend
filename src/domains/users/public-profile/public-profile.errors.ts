import { NotFoundError } from '@/shared/errors/http-errors';

export class ProfileNotFoundError extends NotFoundError {
  constructor() {
    super('Perfil não encontrado', 'PROFILE_NOT_FOUND');
  }
}
