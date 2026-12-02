import { OrderStatus } from '@/generated/prisma/enums';
import { z } from '@/lib/zod';
import { paginationQuerySchema } from '@/shared/utils/pagination';

export const createOrderSchema = z.object({
  listingId: z.uuid(),
  addressId: z.uuid(),
  shippingServiceId: z.string().trim().min(1).max(20),
  cpf: z.string().trim().max(14).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderIdParamSchema = z.object({ id: z.uuid() });

export const listOrdersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(OrderStatus).optional(),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

export const PROBLEM_DESCRIPTION_MAX_LENGTH = 500;
const DESCRIBE_THE_PROBLEM = 'Descreva o problema.';

export const reportProblemSchema = z.object({
  description: z
    .string({ error: DESCRIBE_THE_PROBLEM })
    .trim()
    .min(1, { error: DESCRIBE_THE_PROBLEM })
    .max(PROBLEM_DESCRIPTION_MAX_LENGTH, {
      error: `Use no máximo ${PROBLEM_DESCRIPTION_MAX_LENGTH} caracteres.`,
    }),
});

export type ReportProblemInput = z.infer<typeof reportProblemSchema>;
