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
