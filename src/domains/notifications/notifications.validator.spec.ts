import { describe, expect, it } from 'vitest';

import { MARK_UNREAD_MAX_IDS, markUnreadBodySchema } from './notifications.validator';

const uuids = (length: number) => Array.from({ length }, () => crypto.randomUUID());
const accepts = (ids: unknown) => markUnreadBodySchema.safeParse({ ids }).success;

describe('markUnreadBodySchema', () => {
  it('CA10: aceita de 1 até 500 ids', () => {
    expect(MARK_UNREAD_MAX_IDS).toBe(500);
    expect(accepts(uuids(1))).toBe(true);
    expect(accepts(uuids(500))).toBe(true);
  });

  it('recusa a lista vazia, mais de 500 ids e id que não é UUID', () => {
    expect(accepts([])).toBe(false);
    expect(accepts(uuids(501))).toBe(false);
    expect(accepts(['nao-e-uuid'])).toBe(false);
  });
});
