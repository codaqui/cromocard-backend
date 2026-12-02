import { describe, expect, it } from 'vitest';

import { profileReportSchema } from './profile-reports.validator';

describe('profileReportSchema', () => {
  it('CA2: exige o motivo', () => {
    expect(profileReportSchema.safeParse({}).success).toBe(false);
  });

  it('CA2: recusa motivo fora da lista', () => {
    expect(profileReportSchema.safeParse({ reason: 'Spam' }).success).toBe(false);
  });

  it('CA3: recusa detalhe com mais de 500 caracteres', () => {
    const result = profileReportSchema.safeParse({
      reason: 'Outro motivo',
      description: 'a'.repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it('L5: "Outro motivo" não exige detalhe e o detalhe vazio vira ausente', () => {
    expect(profileReportSchema.parse({ reason: 'Outro motivo', description: '  ' })).toEqual({
      reason: 'Outro motivo',
      description: undefined,
    });
  });
});
