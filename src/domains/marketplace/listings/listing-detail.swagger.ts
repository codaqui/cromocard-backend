import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

import { listingIdParamSchema } from './listing-detail.validator';

const named = z.object({ name: z.string() }).nullable();

const location = z
  .object({ city: z.string().openapi({ example: 'São Paulo' }), state: z.string().length(2) })
  .nullable()
  .openapi({ description: 'Cidade do endereço principal do vendedor' });

const detail = z.object({
  id: z.uuid(),
  price: z.string().openapi({ example: '1750.00' }),
  availableQuantity: z.number().int().min(0),
  availability: z.enum(['AVAILABLE', 'UNAVAILABLE']).openapi({
    description: 'UNAVAILABLE quando o anúncio está pausado, encerrado ou esgotado (R16)',
  }),
  card: z.object({
    id: z.uuid(),
    name: z.string().openapi({ example: 'Lionel Messi' }),
    number: z.string().nullable(),
    frontImageUrl: z.string().nullable(),
    album: z.object({ title: z.string() }).nullable(),
    category: named,
    rarity: named,
    language: named,
  }),
  condition: named,
  seller: z.object({ id: z.uuid(), username: z.string().nullable(), location }),
});

export function registerListingDetailDocs(registry: OpenAPIRegistry): void {
  registry.registerPath({
    method: 'get',
    path: '/listings/{id}',
    tags: ['Marketplace - Anúncios'],
    summary: 'Detalhe público do anúncio (CCD072, R25)',
    request: { params: listingIdParamSchema },
    responses: {
      200: {
        description: 'Anúncio, carta, condição e vendedor',
        content: { 'application/json': { schema: z.object({ data: detail }) } },
      },
      400: { description: 'VALIDATION_ERROR: id não é uuid' },
      404: {
        description:
          'LISTING_NOT_FOUND: inexistente, excluído ou de vendedor suspenso, bloqueado ou excluído',
      },
    },
  });
}
