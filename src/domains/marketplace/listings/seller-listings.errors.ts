import { BusinessRuleError, NotFoundError, ValidationError } from '@/shared/errors/http-errors';

export class StripeAccountNotReadyError extends BusinessRuleError {
  constructor() {
    super('Conecte sua conta de recebimento antes de anunciar', 'STRIPE_ACCOUNT_NOT_READY');
  }
}

export class PrimaryAddressRequiredError extends BusinessRuleError {
  constructor() {
    super(
      'Cadastre seu endereço principal antes de anunciar. Ele é a origem do frete.',
      'PRIMARY_ADDRESS_REQUIRED',
    );
  }
}

export class ListingCardNotFoundError extends NotFoundError {
  constructor() {
    super('Carta não encontrada no catálogo', 'CARD_NOT_FOUND');
  }
}

export class CardConditionNotFoundError extends NotFoundError {
  constructor() {
    super('Condição da carta não encontrada', 'CARD_CONDITION_NOT_FOUND');
  }
}

export class ForeignListingPhotoError extends ValidationError {
  constructor() {
    super([{ field: 'photoUrls', message: 'Envie as fotos pelo upload do anúncio' }]);
  }
}

export class InvalidListingStatusError extends BusinessRuleError {
  constructor() {
    super('Esta ação não vale para o status atual do anúncio', 'INVALID_LISTING_STATUS');
  }
}

export class ListingHasPendingOrderError extends BusinessRuleError {
  constructor() {
    super(
      'Este anúncio tem uma compra em andamento e não pode ser pausado agora',
      'LISTING_HAS_PENDING_ORDER',
    );
  }
}

export class ListingHasOpenOrdersError extends BusinessRuleError {
  constructor() {
    super(
      'Este anúncio tem pedidos em andamento e não pode ser excluído',
      'LISTING_HAS_OPEN_ORDERS',
    );
  }
}

export class ReactivationAccountRestrictedError extends BusinessRuleError {
  constructor() {
    super('Não foi possível reativar: sua conta está com restrição', 'STRIPE_ACCOUNT_NOT_READY');
  }
}
