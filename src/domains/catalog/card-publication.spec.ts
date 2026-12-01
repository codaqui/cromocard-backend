import { describe, expect, it } from 'vitest';

import { ValidationError } from '@/shared/errors/http-errors';

import { ensurePublishable, missingToPublish } from './card-publication';

const complete = {
  name: 'Charizard',
  categoryId: 'franquia',
  rarityId: 'raridade',
  languageId: 'idioma',
  frontImageUrl: 'http://localhost:3000/uploads/cards/frente.png',
};

describe('missingToPublish', () => {
  it('CCD106 R5: carta completa não tem nada faltando', () => {
    expect(missingToPublish(complete)).toEqual([]);
  });

  it('CCD106 CA4: lista a raridade que falta com a mensagem do campo', () => {
    expect(missingToPublish({ ...complete, rarityId: null })).toEqual([
      { field: 'rarityId', message: 'Selecione a raridade.' },
    ]);
  });

  it('CCD106 R5: texto vazio conta como faltando, na ordem do formulário', () => {
    const fields = missingToPublish({ name: '', frontImageUrl: '' }).map(({ field }) => field);

    expect(fields).toEqual(['name', 'categoryId', 'rarityId', 'languageId', 'frontImageUrl']);
  });
});

describe('ensurePublishable', () => {
  it('CCD106 R6: recusa com 400 e os campos que faltam', () => {
    const error = (() => {
      try {
        ensurePublishable({ ...complete, languageId: undefined });
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details).toEqual([
      { field: 'languageId', message: 'Selecione o idioma.' },
    ]);
  });

  it('CCD106 R5: aceita a carta completa', () => {
    expect(() => ensurePublishable(complete)).not.toThrow();
  });
});
