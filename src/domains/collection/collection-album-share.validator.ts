import { z } from '@/lib/zod';
import { isValidUsername, normalizeUsername } from '@/shared/validators/username';

import { albumIdParamSchema } from './collection-album-detail.validator';

export const updateAlbumShareBodySchema = z.strictObject(
  {
    showMissingOnShare: z.boolean({
      error: 'Informe se as cartas faltantes aparecem na página do link.',
    }),
  },
  { error: 'Envie só a opção de mostrar as cartas faltantes.' },
);

export type UpdateAlbumShareInput = z.infer<typeof updateAlbumShareBodySchema>;

export const sharedAlbumParamsSchema = albumIdParamSchema.extend({
  username: z
    .string()
    .refine(isValidUsername, { error: 'Informe um nome de usuário válido.' })
    .transform(normalizeUsername),
});
