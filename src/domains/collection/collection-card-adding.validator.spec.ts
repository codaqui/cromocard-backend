import { describe, expect, it } from 'vitest';

import { addCardBodySchema } from './collection-card-adding.validator';

describe('addCardBodySchema', () => {
  it('R3: aceita a carta pelo uuid', () => {
    const cardId = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

    expect(addCardBodySchema.safeParse({ cardId }).data).toEqual({ cardId });
  });

  it('VALIDATION_ERROR: recusa a carta que não é uuid e o corpo sem carta', () => {
    expect(addCardBodySchema.safeParse({ cardId: 'carta-9' }).error?.issues[0]?.message).toBe(
      'Informe uma carta válida.',
    );
    expect(addCardBodySchema.safeParse({}).success).toBe(false);
  });
});
