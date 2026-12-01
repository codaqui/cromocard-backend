import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';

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

export class CardAlreadyInCollectionError extends ConflictError {
  constructor() {
    super('A carta já está na sua coleção', 'CARD_ALREADY_IN_COLLECTION');
  }
}

export class CardStatusUnchangedError extends BusinessRuleError {
  constructor() {
    super('A carta já está com este status na sua coleção', 'CARD_STATUS_UNCHANGED');
  }
}
