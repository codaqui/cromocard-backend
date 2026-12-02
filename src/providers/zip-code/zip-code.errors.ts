import { AppError } from '@/shared/errors/app-error';

export class ZipCodeUnavailableError extends AppError {
  constructor() {
    super({
      statusCode: 503,
      code: 'ZIP_CODE_UNAVAILABLE',
      message: 'A busca de CEP está fora do ar agora. Preencha o endereço à mão.',
    });
  }
}
