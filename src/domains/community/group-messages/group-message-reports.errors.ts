import { BusinessRuleError, ConflictError } from '@/shared/errors/http-errors';

export class CannotReportOwnMessageError extends BusinessRuleError {
  constructor() {
    super('Você não pode denunciar a própria mensagem', 'CANNOT_REPORT_OWN_MESSAGE');
  }
}

export class AlreadyReportedError extends ConflictError {
  constructor() {
    super('Você já denunciou esta mensagem', 'ALREADY_REPORTED');
  }
}
