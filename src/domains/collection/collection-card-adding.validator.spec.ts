import { describe, expect, it } from 'vitest';

import { addCardBodySchema } from './collection-card-adding.validator';

const cardId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('addCardBodySchema', () => {
  it('CCD022 R3: aceita a carta pelo uuid, com 1 unidade quando a quantidade não vem', () => {
    expect(addCardBodySchema.safeParse({ cardId }).data).toEqual({ cardId, quantity: 1 });
  });

  it('VALIDATION_ERROR: recusa a carta que não é uuid e o corpo sem carta', () => {
    expect(addCardBodySchema.safeParse({ cardId: 'carta-9' }).error?.issues[0]?.message).toBe(
      'Informe uma carta válida.',
    );
    expect(addCardBodySchema.safeParse({}).success).toBe(false);
  });

  it('CCD036 R5: aceita a quantidade de 1 a 999', () => {
    for (const quantity of [1, 2, 999]) {
      expect(addCardBodySchema.safeParse({ cardId, quantity }).data).toEqual({ cardId, quantity });
    }
  });

  it.each([0, -1, 1.5, 1000, '2', null])(
    'CCD036 CA5: recusa a quantidade %o com "Informe um número inteiro de 1 a 999."',
    (quantity) => {
      const result = addCardBodySchema.safeParse({ cardId, quantity });

      expect(result.error?.issues[0]?.message).toBe('Informe um número inteiro de 1 a 999.');
    },
  );
});
