import { describe, expect, it } from 'vitest';

import { cardIdParamSchema, markCardBodySchema } from './collection-card-marking.validator';

describe('markCardBodySchema', () => {
  it('R3: aceita os três marcadores', () => {
    for (const status of ['OWNED', 'MISSING', 'DUPLICATE']) {
      expect(markCardBodySchema.safeParse({ status }).data).toEqual({ status });
    }
  });

  it('VALIDATION_ERROR: recusa status fora do enum e corpo sem status', () => {
    expect(markCardBodySchema.safeParse({ status: 'VENDIDA' }).error?.issues[0]?.message).toBe(
      'Escolha possuo, faltante ou repetida.',
    );
    expect(markCardBodySchema.safeParse({}).success).toBe(false);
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
