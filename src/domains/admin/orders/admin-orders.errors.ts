import { BusinessRuleError } from '@/shared/errors/http-errors';

export class OrderAlreadyClosedError extends BusinessRuleError {
  constructor() {
    super('Pedido encerrado: não há ações disponíveis.', 'ORDER_ALREADY_CLOSED');
  }
}
