import { BusinessRuleError } from '@/shared/errors/http-errors';

export class GroupUnavailableError extends BusinessRuleError {
  constructor() {
    super('Este grupo não está disponível para ser favoritado.', 'GROUP_UNAVAILABLE');
  }
}
