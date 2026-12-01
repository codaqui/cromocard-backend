import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';
import { isValidCpf, normalizeCpf } from '@/shared/validators/cpf';
import { isValidPhone, normalizePhone } from '@/shared/validators/phone';
import { reasonBodySchema, warningReasonBodySchema } from '@/shared/validators/reason';
import { isValidUsername, normalizeUsername } from '@/shared/validators/username';

const userRoleSchema = z.enum(['CUSTOMER', 'SELLER', 'ADMIN']);
const userStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED']);
const userSortSchema = z.enum(['name', '-name', 'email', '-email', 'createdAt', '-createdAt']);

export const SUSPENSION_DAY_OPTIONS = [3, 7, 15, 30] as const;
const suspensionDaysSchema = z.union(SUSPENSION_DAY_OPTIONS.map((days) => z.literal(days)));

export const listUsersQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).optional(),
  role: userRoleSchema.optional(),
  status: userStatusSchema.optional(),
  sort: userSortSchema.optional(),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

const emailSchema = z.string().trim().toLowerCase().max(160).pipe(z.email());

const usernameSchema = z
  .string()
  .trim()
  .refine(isValidUsername, { error: 'Use de 3 a 30 letras minúsculas, números, ponto ou _' })
  .transform(normalizeUsername);

const cpfSchema = z
  .string()
  .trim()
  .refine(isValidCpf, { error: 'CPF inválido' })
  .transform(normalizeCpf);

const phoneSchema = z
  .string()
  .trim()
  .refine(isValidPhone, { error: 'Telefone inválido, informe o DDD' })
  .transform(normalizePhone);

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  role: userRoleSchema,
  username: usernameSchema.optional(),
  cpf: cpfSchema.optional(),
  phone: phoneSchema.optional(),
  sendActivation: z.boolean().default(true),
});

export const adminUpdateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    email: emailSchema.optional(),
    role: userRoleSchema.optional(),
    username: usernameSchema.nullable().optional(),
    cpf: cpfSchema.nullable().optional(),
    phone: phoneSchema.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Informe ao menos um campo para alterar',
  });

export const reasonSchema = reasonBodySchema;

const reportIdSchema = z.uuid().optional();

export const warnUserSchema = warningReasonBodySchema.extend({
  reportId: reportIdSchema,
});

export const suspendUserSchema = reasonBodySchema.extend({
  days: suspensionDaysSchema,
  reportId: reportIdSchema,
});

export const blockUserSchema = reasonBodySchema.extend({
  reportId: reportIdSchema,
});

export const userIdParamSchema = z.object({
  id: z.uuid(),
});

/** Na conta com senha vale a senha atual; na conta sem senha (Google), "EXCLUIR" (CCD052, L2). */
export const DELETE_CONFIRMATION_WORD = 'EXCLUIR';

export const deleteMeSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  confirmation: z.string().trim().max(20).optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
export type ReasonInput = z.infer<typeof reasonSchema>;
export type WarnUserInput = z.infer<typeof warnUserSchema>;
export type SuspendUserInput = z.infer<typeof suspendUserSchema>;
export type BlockUserInput = z.infer<typeof blockUserSchema>;
export type DeleteMeInput = z.infer<typeof deleteMeSchema>;
