import { z } from '@/lib/zod';

import { MUTE_PERIODS } from './group-mute';

export const groupParamsSchema = z.object({
  id: z.uuid({ error: 'Identificador inválido.' }),
});

export const muteGroupBodySchema = z.object({
  period: z.enum(MUTE_PERIODS, { error: 'Período inválido.' }),
});

export type MuteGroupBody = z.infer<typeof muteGroupBodySchema>;
