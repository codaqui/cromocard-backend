import { AppError, type ErrorDetail } from '@/shared/errors/app-error';
import { ValidationError } from '@/shared/errors/http-errors';

export class InvalidReferenceError extends AppError {
  constructor(details: ErrorDetail[]) {
    super({
      statusCode: 422,
      code: 'INVALID_REFERENCE',
      message: 'A solicitação cita um item que não está disponível no catálogo',
      details,
    });
  }
}

export class FranchiseRequiredError extends ValidationError {
  constructor() {
    super([{ field: 'data.categoryId', message: 'Informe a franquia.' }]);
  }
}
