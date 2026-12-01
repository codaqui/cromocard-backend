import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import { z } from '@/lib/zod';

const tags = ['Catálogo - Filtros públicos'];
const references = z.array(z.object({ id: z.uuid(), name: z.string() }));
const json = { content: { 'application/json': { schema: z.object({ data: references }) } } };

const listPath = (path: string, summary: string): RouteConfig => ({
  method: 'get',
  path,
  tags,
  summary,
  responses: { 200: { description: 'Opções do filtro', ...json } },
});

export function registerRaritiesDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(
    listPath('/rarities', 'Raridades na ordem do cadastro, para o filtro (CCD028)'),
  );
}

export function registerLanguagesDocs(registry: OpenAPIRegistry): void {
  registry.registerPath(
    listPath('/languages', 'Idiomas em ordem alfabética, para o filtro (CCD029)'),
  );
}
