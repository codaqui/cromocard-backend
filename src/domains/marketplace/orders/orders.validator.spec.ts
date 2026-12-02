import { describe, expect, it } from 'vitest';

import { reportProblemSchema } from './orders.validator';

const messagesOf = (body: unknown) =>
  reportProblemSchema.safeParse(body).error?.issues.map(({ message }) => message);

describe('reportProblemSchema (CCD110, R15 e R17)', () => {
  it('CA17: aceita a descrição sem os espaços das pontas', () => {
    expect(reportProblemSchema.parse({ description: '  Chegou dobrada.  ' })).toEqual({
      description: 'Chegou dobrada.',
    });
  });

  it('CA16: aceita até 500 caracteres', () => {
    expect(reportProblemSchema.safeParse({ description: 'a'.repeat(500) }).success).toBe(true);
  });

  it.each([
    ['vazia', { description: '' }],
    ['só com espaços', { description: '    ' }],
    ['ausente', {}],
  ])('CA16: recusa a descrição %s com "Descreva o problema."', (_case, body) => {
    expect(messagesOf(body)).toEqual(['Descreva o problema.']);
  });

  it('CA16: recusa 501 caracteres', () => {
    expect(messagesOf({ description: 'a'.repeat(501) })).toEqual(['Use no máximo 500 caracteres.']);
  });
});
