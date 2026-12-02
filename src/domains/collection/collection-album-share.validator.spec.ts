import { describe, expect, it } from 'vitest';

import {
  sharedAlbumParamsSchema,
  updateAlbumShareBodySchema,
} from './collection-album-share.validator';

const ALBUM_ID = '0190a000-0000-7002-8418-03954948a887';

describe('updateAlbumShareBodySchema', () => {
  it('R8: aceita ligar e desligar a opção das faltantes', () => {
    expect(updateAlbumShareBodySchema.parse({ showMissingOnShare: false })).toEqual({
      showMissingOnShare: false,
    });
    expect(updateAlbumShareBodySchema.parse({ showMissingOnShare: true })).toEqual({
      showMissingOnShare: true,
    });
  });

  it('VALIDATION_ERROR: a opção é obrigatória e booleana', () => {
    const message = 'Informe se as cartas faltantes aparecem na página do link.';

    expect(updateAlbumShareBodySchema.safeParse({}).error?.issues[0]?.message).toBe(message);
    expect(
      updateAlbumShareBodySchema.safeParse({ showMissingOnShare: 'sim' }).error?.issues[0]?.message,
    ).toBe(message);
  });

  it('VALIDATION_ERROR: recusa campo a mais', () => {
    const result = updateAlbumShareBodySchema.safeParse({
      showMissingOnShare: true,
      isPublic: true,
    });

    expect(result.error?.issues[0]?.message).toBe(
      'Envie só a opção de mostrar as cartas faltantes.',
    );
  });
});

describe('sharedAlbumParamsSchema', () => {
  it('R9: normaliza o nome de usuário, sem o @ e em minúsculas', () => {
    expect(sharedAlbumParamsSchema.parse({ username: '@Elisa.Raras', albumId: ALBUM_ID })).toEqual({
      username: 'elisa.raras',
      albumId: ALBUM_ID,
    });
  });

  it('VALIDATION_ERROR: recusa nome de usuário fora do formato', () => {
    const result = sharedAlbumParamsSchema.safeParse({ username: 'el', albumId: ALBUM_ID });

    expect(result.error?.issues[0]?.message).toBe('Informe um nome de usuário válido.');
  });

  it('VALIDATION_ERROR: o álbum precisa ser um uuid', () => {
    const result = sharedAlbumParamsSchema.safeParse({ username: 'elisa.raras', albumId: 'copa' });

    expect(result.error?.issues[0]?.message).toBe('Informe um álbum válido.');
  });
});
