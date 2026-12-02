import { AppError } from '@/shared/errors/app-error';
import { ReportAlreadyPendingError } from '@/shared/reports/pending-report';

export class CannotReportSelfError extends AppError {
  constructor() {
    super({
      statusCode: 400,
      code: 'CANNOT_REPORT_SELF',
      message: 'Você não pode denunciar o próprio perfil',
    });
  }
}

export class ProfileReportAlreadyPendingError extends ReportAlreadyPendingError {
  constructor() {
    super('Você já denunciou este perfil. A moderação está analisando.');
  }
}
