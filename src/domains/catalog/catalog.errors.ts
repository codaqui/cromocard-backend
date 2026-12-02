import { AppError, type ErrorDetail } from '@/shared/errors/app-error';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';
import {
  isUniqueConstraintError,
  uniqueConstraintFields,
  type UniqueIndexFields,
} from '@/shared/errors/unique-constraint';

export class AlbumNotFoundError extends NotFoundError {
  constructor() {
    super('Álbum não encontrado', 'ALBUM_NOT_FOUND');
  }
}

export class CardNotFoundError extends NotFoundError {
  constructor() {
    super('Carta não encontrada', 'CARD_NOT_FOUND');
  }
}

export class CategoryNotFoundError extends NotFoundError {
  constructor() {
    super('Categoria não encontrada', 'CATEGORY_NOT_FOUND');
  }
}

export class RarityNotFoundError extends NotFoundError {
  constructor() {
    super('Raridade não encontrada', 'RARITY_NOT_FOUND');
  }
}

export class LanguageNotFoundError extends NotFoundError {
  constructor() {
    super('Idioma não encontrado', 'LANGUAGE_NOT_FOUND');
  }
}

function numberTakenDetails(number?: string | null): ErrorDetail[] | undefined {
  if (!number) return undefined;
  return [{ field: 'number', message: `A numeração ${number} já existe neste álbum.` }];
}

export class CardNumberTakenError extends ConflictError {
  constructor(number?: string | null) {
    super(
      'Já existe uma carta com este número no álbum',
      'CARD_NUMBER_TAKEN',
      numberTakenDetails(number),
    );
  }
}

export class CardNumberOfDeletedCardError extends ConflictError {
  constructor() {
    super('O número pertence a uma carta excluída deste álbum', 'CARD_NUMBER_TAKEN');
  }
}

export class AlbumHasCardsError extends BusinessRuleError {
  constructor() {
    super('O álbum tem cartas cadastradas e não pode ser excluído', 'ALBUM_HAS_CARDS');
  }
}

export class CardInUseError extends BusinessRuleError {
  constructor() {
    super('A carta já está em coleções e não pode ser excluída', 'CARD_IN_USE');
  }
}

export class CategoryInUseError extends BusinessRuleError {
  constructor() {
    super(
      'A categoria tem álbuns, cartas ou subcategorias e não pode ser excluída',
      'CATEGORY_IN_USE',
    );
  }
}

export class SlugTakenError extends ConflictError {
  constructor() {
    super('Já existe uma categoria com um nome que gera o mesmo slug', 'SLUG_TAKEN', [
      { field: 'name', message: 'Já existe uma categoria com este nome' },
    ]);
  }
}

export function rejectDuplicateSlug(error: unknown): never {
  if (isUniqueConstraintError(error)) throw new SlugTakenError();
  throw error;
}

export class CategoryParentInvalidError extends BusinessRuleError {
  constructor() {
    super(
      'A categoria não pode ficar dentro dela mesma nem de uma subcategoria dela',
      'CATEGORY_PARENT_INVALID',
    );
  }
}

export const CARD_CATEGORY_MISMATCH_MESSAGE =
  'A franquia da carta precisa ser a mesma do álbum dela';

export class CardCategoryMismatchError extends BusinessRuleError {
  constructor() {
    super(CARD_CATEGORY_MISMATCH_MESSAGE, 'CARD_CATEGORY_MISMATCH');
  }
}

export function rejectDuplicateNumber(error: unknown, number?: string | null): never {
  if (isUniqueConstraintError(error)) throw new CardNumberTakenError(number);
  throw error;
}

export class CardCodeTakenError extends ConflictError {
  constructor(ownerName?: string) {
    const owner = ownerName ?? 'outra carta';
    super('Já existe uma carta com este código', 'CARD_CODE_TAKEN', [
      { field: 'code', message: `Este código já está em uso por ${owner}.` },
    ]);
  }
}

const CARDS_UNIQUE_INDEXES: UniqueIndexFields = {
  cards_code_key: ['code'],
  cards_album_id_number_key: ['albumId', 'number'],
};

export function rejectDuplicateCard(number?: string | null) {
  return (error: unknown): never => {
    if (uniqueConstraintFields(error, CARDS_UNIQUE_INDEXES).includes('code')) {
      throw new CardCodeTakenError();
    }
    return rejectDuplicateNumber(error, number);
  };
}

export class CsvInvalidError extends AppError {
  constructor(details: ErrorDetail[]) {
    super({
      statusCode: 422,
      code: 'CSV_INVALID',
      message: 'O arquivo tem linhas com erro e nenhuma carta foi importada',
      details,
    });
  }
}

export class DefaultCategoryNotRootError extends BusinessRuleError {
  constructor() {
    super(
      'Só uma franquia, sem categoria pai, pode ser categoria padrão',
      'DEFAULT_CATEGORY_NOT_ROOT',
    );
  }
}

export class CardAlreadyPublishedError extends ConflictError {
  constructor() {
    super('A carta já está publicada no catálogo', 'ALREADY_PUBLISHED');
  }
}
