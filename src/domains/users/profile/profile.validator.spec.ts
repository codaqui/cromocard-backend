import { describe, expect, it } from 'vitest';

import { updateMeSchema } from './profile.validator';

const fieldErrors = (body: unknown) => {
  const result = updateMeSchema.safeParse(body);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('updateMeSchema', () => {
  it('CA2: recusa o nome vazio', () => {
    expect(fieldErrors({ name: '   ' })).toEqual(['name']);
  });

  it('CA20: recusa o @ com maiúscula, espaço e símbolo, e aceita o formato do cadastro', () => {
    expect(fieldErrors({ username: 'Ana Colecionadora!' })).toEqual(['username']);
    expect(updateMeSchema.parse({ username: 'ana.tcg' }).username).toBe('ana.tcg');
  });

  it('CA25: o @ definido não pode ficar em branco nem ser apagado', () => {
    expect(fieldErrors({ username: '' })).toEqual(['username']);
    expect(fieldErrors({ username: null })).toEqual(['username']);
  });

  it('aceita a bio com 300 caracteres e recusa com 301', () => {
    expect(fieldErrors({ bio: 'a'.repeat(300) })).toEqual([]);
    expect(fieldErrors({ bio: 'a'.repeat(301) })).toEqual(['bio']);
  });

  it('a bio em branco vira nula, e o celular pode ser apagado', () => {
    expect(updateMeSchema.parse({ bio: '   ', phone: null })).toEqual({ bio: null, phone: null });
  });

  it('recusa o celular sem DDD', () => {
    expect(fieldErrors({ phone: '91234-5678' })).toEqual(['phone']);
  });
});
