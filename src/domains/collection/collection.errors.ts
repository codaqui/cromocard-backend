import { NotFoundError } from '@/shared/errors/http-errors';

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
