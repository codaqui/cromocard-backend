import { z } from '@/lib/zod';

const ZIP_CODE = /^(\d{5})-?(\d{3})$/;
const STATE = /^[A-Za-z]{2}$/;

const text = (max: number) => z.string().trim().min(1, 'Campo obrigatório.').max(max);

export const createAddressSchema = z.object({
  label: text(60),
  zipCode: z
    .string()
    .trim()
    .regex(ZIP_CODE, 'CEP inválido.')
    .transform((value) => value.replace(ZIP_CODE, '$1-$2')),
  street: text(160),
  number: text(15),
  complement: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((value) => value || null),
  neighborhood: text(90),
  city: text(90),
  state: z
    .string()
    .trim()
    .regex(STATE, 'UF inválida.')
    .transform((value) => value.toUpperCase()),
});

export const createAddressBodySchema = createAddressSchema.extend({
  isPrimary: z.boolean().optional(),
});

export const updateAddressSchema = createAddressSchema.partial().extend({
  isPrimary: z.literal(true).optional(),
});

export const addressIdParamSchema = z.object({ id: z.uuid() });

export type CreateAddressInput = z.infer<typeof createAddressBodySchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
