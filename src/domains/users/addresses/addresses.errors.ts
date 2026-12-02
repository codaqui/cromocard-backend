import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

export class AddressNotFoundError extends NotFoundError {
  constructor() {
    super('Endereço não encontrado', 'ADDRESS_NOT_FOUND');
  }
}

export class PrimaryAddressRequiredError extends BusinessRuleError {
  constructor() {
    super(
      'Escolha outro endereço como principal antes de remover este',
      'PRIMARY_ADDRESS_REQUIRED',
    );
  }
}
