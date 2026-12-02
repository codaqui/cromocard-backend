import { z } from '@/lib/zod';

const ZIP_CODE = /^\d{5}-?\d{3}$/;

export const zipCodeParamSchema = z.object({
  zipCode: z.string().trim().regex(ZIP_CODE, { error: 'CEP inválido' }),
});
