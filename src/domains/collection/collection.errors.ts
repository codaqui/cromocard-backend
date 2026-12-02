import { BusinessRuleError, NotFoundError } from '@/shared/errors/http-errors';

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

export class AlbumNotInCollectionError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado na sua coleção', 'ALBUM_NOT_FOUND');
  }
}
