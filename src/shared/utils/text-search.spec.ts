import { describe, expect, it } from 'vitest';

import { containsInsensitive, escapeLikePattern } from './text-search';

describe('text-search', () => {
  it('escapa os curingas do LIKE para o termo valer ao pé da letra', () => {
    expect(escapeLikePattern('50%_off\\x')).toBe('50\\%\\_off\\\\x');
  });

  it('mantém o termo sem curingas como veio', () => {
    expect(escapeLikePattern('Mbappé 10')).toBe('Mbappé 10');
  });

  it('monta o filtro por trecho, sem diferenciar maiúsculas, com o termo escapado', () => {
    expect(containsInsensitive('%%')).toEqual({ contains: '\\%\\%', mode: 'insensitive' });
  });
});
