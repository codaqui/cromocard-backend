import { z } from '@/lib/zod';

export const createOrderSchema = z.object({
  listingId: z.uuid(),
  addressId: z.uuid(),
  shippingServiceId: z.string().trim().min(1).max(20),
  cpf: z.string().trim().max(14).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderIdParamSchema = z.object({ id: z.uuid() });
