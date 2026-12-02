import { AppError } from '@/shared/errors/app-error';
import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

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

export class OrderNotFoundError extends NotFoundError {
  constructor() {
    super('Pedido não encontrado', 'ORDER_NOT_FOUND');
  }
}

export class InvalidOrderStatusError extends BusinessRuleError {
  constructor(message = 'Este pedido não pode mais ser confirmado.') {
    super(message, 'INVALID_ORDER_STATUS');
  }
}

export class ProblemAlreadyReportedError extends BusinessRuleError {
  constructor() {
    super('O problema deste pedido já foi relatado.', 'PROBLEM_ALREADY_REPORTED');
  }
}

export class SellerAccountNotReadyError extends BusinessRuleError {
  constructor() {
    super(
      'A conta de recebimento do vendedor ainda não está pronta. O valor fica retido e é liberado assim que ela estiver.',
      'STRIPE_ACCOUNT_NOT_READY',
    );
  }
}

export class PaymentChargeMissingError extends BusinessRuleError {
  constructor() {
    super(
      'Não encontramos a cobrança deste pedido. O valor fica retido até o suporte analisar.',
      'PAYMENT_CHARGE_MISSING',
    );
  }
}
