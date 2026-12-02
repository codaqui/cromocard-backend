import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';

export class CollectionPrivateError extends BusinessRuleError {
  constructor() {
    super('Ligue Coleção pública para compartilhar', 'COLLECTION_PRIVATE');
  }
}

export class UsernameRequiredError extends BusinessRuleError {
  constructor() {
    super('Defina um nome de usuário no Perfil para compartilhar', 'USERNAME_REQUIRED');
  }
}

export class ProfileNotFoundError extends NotFoundError {
  constructor() {
    super('Perfil não encontrado', 'PROFILE_NOT_FOUND');
  }
}

export class SharedCollectionNotFoundError extends NotFoundError {
  constructor() {
    super('Coleção não encontrada', 'COLLECTION_NOT_FOUND');
  }
}

export class CollectionAlbumNotFoundError extends NotFoundError {
  constructor() {
    super('Este álbum não está na sua coleção', 'COLLECTION_ALBUM_NOT_FOUND');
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

export class AlbumHasNoMarkingsError extends BusinessRuleError {
  constructor() {
    super('O álbum não tem nenhuma carta marcada para resetar', 'ALBUM_HAS_NO_MARKINGS');
  }
}

export class SharedAlbumNotFoundError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado', 'SHARED_ALBUM_NOT_FOUND');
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

export class AlbumNotInCollectionError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado na sua coleção', 'ALBUM_NOT_FOUND');
  }
}
