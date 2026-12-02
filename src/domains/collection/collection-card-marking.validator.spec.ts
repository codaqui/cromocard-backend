import { describe, expect, it } from 'vitest';

import {
  cardIdParamSchema,
  updateCollectionCardBodySchema,
} from './collection-card-marking.validator';

const parse = (body: unknown) => updateCollectionCardBodySchema.safeParse(body);
const BODY_MESSAGE = 'Informe o status (possuo, faltante ou repetida) ou a quantidade, de 1 a 999.';

describe('updateCollectionCardBodySchema', () => {
  it('CCD014 R3: aceita os três marcadores', () => {
    for (const status of ['OWNED', 'MISSING', 'DUPLICATE']) {
      expect(parse({ status }).data).toEqual({ status });
    }
  });

  it('CCD017 R5: aceita a quantidade inteira de 1 a 999', () => {
    expect(parse({ quantity: 1 }).data).toEqual({ quantity: 1 });
    expect(parse({ quantity: 999 }).data).toEqual({ quantity: 999 });
  });

  it.each([
    ['negativa', -1],
    ['zero', 0],
    ['acima de 999', 1000],
  ])('CA2: recusa a quantidade %s com a mensagem do intervalo', (_name, quantity) => {
    expect(parse({ quantity }).error?.issues[0]?.message).toBe(
      'Informe um número inteiro de 1 a 999.',
    );
  });

  it.each([
    ['decimal', 1.5],
    ['em texto', 'abc'],
    ['em texto com número', '2'],
  ])('CA2: recusa a quantidade %s com VALIDATION_ERROR', (_name, quantity) => {
    expect(parse({ quantity }).error?.issues[0]?.message).toBe(BODY_MESSAGE);
  });

  it('VALIDATION_ERROR: recusa status fora do enum, os dois campos juntos e corpo vazio', () => {
    expect(parse({ status: 'VENDIDA' }).success).toBe(false);
    expect(parse({ status: 'OWNED', quantity: 2 }).success).toBe(false);
    expect(parse({}).error?.issues[0]?.message).toBe(BODY_MESSAGE);
  });
});

describe('cardIdParamSchema', () => {
  it('VALIDATION_ERROR: a carta precisa ser um uuid', () => {
    expect(cardIdParamSchema.safeParse({ cardId: 'carta-9' }).error?.issues[0]?.message).toBe(
      'Informe uma carta válida.',
    );
    const cardId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    expect(cardIdParamSchema.safeParse({ cardId }).data).toEqual({ cardId });
  });
});
