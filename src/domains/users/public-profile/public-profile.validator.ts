import { z } from '@/lib/zod';

export const publicProfileParamsSchema = z.object({ userId: z.uuid() });

export type PublicProfileParams = z.infer<typeof publicProfileParamsSchema>;
