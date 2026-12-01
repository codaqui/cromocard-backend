import type { ErrorDetail } from '@/shared/errors/app-error';
import { ValidationError } from '@/shared/errors/http-errors';

export interface PublishableCard {
  name?: string | null;
  categoryId?: string | null;
  rarityId?: string | null;
  languageId?: string | null;
  frontImageUrl?: string | null;
}

type RequiredField = keyof PublishableCard;

const REQUIRED_TO_PUBLISH: Record<RequiredField, string> = {
  name: 'Informe o nome da carta.',
  categoryId: 'Selecione a franquia.',
  rarityId: 'Selecione a raridade.',
  languageId: 'Selecione o idioma.',
  frontImageUrl: 'Envie a imagem da frente.',
};

export function missingToPublish(card: PublishableCard): ErrorDetail[] {
  return Object.entries(REQUIRED_TO_PUBLISH)
    .filter(([field]) => !card[field as RequiredField])
    .map(([field, message]) => ({ field, message }));
}

export function ensurePublishable(card: PublishableCard): void {
  const missing = missingToPublish(card);
  if (missing.length > 0) throw new ValidationError(missing);
}
