import type { z } from '@/lib/zod';
import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

export class InvalidAuditLogError extends Error {
  constructor(readonly issues: z.core.$ZodIssue[]) {
    super(`Registro de auditoria inválido: ${issues.map((issue) => issue.message).join('; ')}`);
    this.name = 'InvalidAuditLogError';
  }
}

export class AuditLogNotFoundError extends NotFoundError {
  constructor() {
    super('Registro de auditoria não encontrado', 'AUDIT_LOG_NOT_FOUND');
  }
}

export class NoAuditLogsToExportError extends NotFoundError {
  constructor() {
    super('Nenhum registro encontrado para os filtros selecionados', 'NO_RECORDS');
  }
}

export class TooManyAuditLogsToExportError extends BusinessRuleError {
  constructor(limit: number) {
    super(
      `A exportação passa de ${limit.toLocaleString('pt-BR')} registros. Refine os filtros e tente de novo`,
      'TOO_MANY_RECORDS',
    );
  }
}
