import { ConflictError } from '@/shared/errors/http-errors';
import { AppError } from '@/shared/errors/app-error';

export class CannotReportSelfError extends AppError {
  constructor() {
    super({
      statusCode: 400,
      code: 'CANNOT_REPORT_SELF',
      message: 'Você não pode denunciar o próprio perfil',
    });
  }
}

export class ProfileReportAlreadyPendingError extends ConflictError {
  constructor() {
    super('Você já denunciou este perfil. A moderação está analisando.', 'REPORT_ALREADY_PENDING');
  }
}
