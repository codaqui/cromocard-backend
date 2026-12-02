import { describe, expect, it } from 'vitest';

import { albumProgress } from './collection-progress';

describe('albumProgress', () => {
  it('CA1: 44 possuídas de 54 dão 81,48%', () => {
    expect(albumProgress(44, 54)).toBe(81.48);
  });

  it('CA3: 43 possuídas de 54 dão 79,63%, com 2 casas arredondadas', () => {
    expect(albumProgress(43, 54)).toBe(79.63);
  });

  it('R9: o álbum completo dá 100% e nunca passa disso', () => {
    expect(albumProgress(54, 54)).toBe(100);
    expect(albumProgress(55, 54)).toBe(100);
  });

  it('R9: álbum sem total de cartas grava 0 (a CCD019 mostra "Progresso indisponível")', () => {
    expect(albumProgress(3, 0)).toBe(0);
  });
});
