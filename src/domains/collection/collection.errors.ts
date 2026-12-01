import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

export class CollectionAlbumNotFoundError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado na sua coleção', 'COLLECTION_ALBUM_NOT_FOUND');
  }
}

export class CollectionCardNotFoundError extends NotFoundError {
  constructor() {
    super('Carta não encontrada nos álbuns da sua coleção', 'COLLECTION_CARD_NOT_FOUND');
  }
}

export class CardStatusUnchangedError extends BusinessRuleError {
  constructor() {
    super('A carta já está com este status na sua coleção', 'CARD_STATUS_UNCHANGED');
  }
}

export class CardNotOwnedError extends BusinessRuleError {
  constructor() {
    super('Marque a carta como possuída antes de mudar a quantidade', 'CARD_NOT_OWNED');
  }
}

export class QuantityAlreadyZeroError extends BusinessRuleError {
  constructor() {
    super('A carta já está com a quantidade zerada na sua coleção', 'QUANTITY_ALREADY_ZERO');
  }
}
