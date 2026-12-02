import { NotFoundError } from '@/shared/errors/http-errors';

export class ZipCodeNotFoundError extends NotFoundError {
  constructor() {
    super('CEP não encontrado. Preencha o endereço à mão.', 'ZIP_CODE_NOT_FOUND');
  }
}
