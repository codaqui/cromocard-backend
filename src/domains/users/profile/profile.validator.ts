import { z } from '@/lib/zod';
import { phoneSchema, usernameSchema } from '@/domains/users/users.validator';

export const BIO_MAX_LENGTH = 300;

const bioSchema = z
  .string()
  .trim()
  .max(BIO_MAX_LENGTH, { error: `Use até ${BIO_MAX_LENGTH} caracteres` })
  .transform((bio) => bio || null);

export const updateMeSchema = z.object({
  name: z.string().trim().min(2, { error: 'Informe o nome' }).max(120).optional(),
  username: usernameSchema.optional(),
  phone: phoneSchema.nullable().optional(),
  bio: bioSchema.nullable().optional(),
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
