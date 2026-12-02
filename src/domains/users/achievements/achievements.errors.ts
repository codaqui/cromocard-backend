import { NotFoundError } from '@/shared/errors/http-errors';

export class AchievementNotFoundError extends NotFoundError {
  constructor() {
    super('Os detalhes desta conquista não podem ser exibidos.', 'ACHIEVEMENT_NOT_FOUND');
  }
}

export class ProfileNotFoundError extends NotFoundError {
  constructor() {
    super('Perfil não encontrado', 'PROFILE_NOT_FOUND');
  }
}
