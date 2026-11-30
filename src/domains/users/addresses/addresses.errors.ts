import { NotFoundError } from '@/shared/errors/http-errors';

export class AddressNotFoundError extends NotFoundError {
  constructor() {
    super('Endereço não encontrado', 'ADDRESS_NOT_FOUND');
  }
}
