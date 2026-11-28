import { AppError } from '@/shared/errors/app-error';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';

export class AccountInactiveError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: 'ACCOUNT_INACTIVE',
      message: 'Sua conta não está ativa para comprar',
    });
  }
}

export class NoShippingAvailableError extends BusinessRuleError {
  constructor() {
    super('Não há frete disponível para este CEP', 'NO_SHIPPING_AVAILABLE');
  }
}

export class SellerWithoutAddressError extends BusinessRuleError {
  constructor() {
    super('Este vendedor ainda não pode enviar cartas', 'SELLER_WITHOUT_ADDRESS');
  }
}

export class CpfInUseError extends ConflictError {
  constructor() {
    const message = 'Este CPF já está em uso em outra conta.';
    super(message, 'CPF_IN_USE', [{ field: 'cpf', message }]);
  }
}

export class OrderNotFoundError extends NotFoundError {
  constructor() {
    super('Pedido não encontrado', 'ORDER_NOT_FOUND');
  }
}
