import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

export class ListingNotFoundError extends NotFoundError {
  constructor() {
    super('Anúncio não encontrado', 'LISTING_NOT_FOUND');
  }
}

export class ListingUnavailableError extends BusinessRuleError {
  constructor() {
    super('Esta carta não está mais disponível', 'LISTING_UNAVAILABLE');
  }
}

export class OwnListingError extends BusinessRuleError {
  constructor() {
    super('Você não pode comprar o seu próprio anúncio', 'OWN_LISTING');
  }
}
