import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

const defaultCategory = z.object({
  id: z.uuid(),
  name: z.string().openapi({ example: 'Pokémon' }),
  slug: z.string().openapi({ example: 'pokemon' }),
});

const defaultCategoriesPath: RouteConfig = {
  method: 'get',
  path: '/categories/default',
  tags: ['Catálogo'],
  summary: 'Categorias padrão, público (CCD078, ordem da CCD104)',
  responses: {
    200: {
      description: 'A fixada primeiro, depois displayOrder e nome',
      content: { 'application/json': { schema: z.object({ data: z.array(defaultCategory) }) } },
    },
  },
};

export function registerPublicCategoriesDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(defaultCategoriesPath);
}
