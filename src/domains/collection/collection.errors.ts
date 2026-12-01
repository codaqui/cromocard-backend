import { NotFoundError } from '@/shared/errors/http-errors';

export class CollectionAlbumNotFoundError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado na sua coleção', 'COLLECTION_ALBUM_NOT_FOUND');
  }
}
