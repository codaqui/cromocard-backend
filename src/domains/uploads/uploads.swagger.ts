import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import {
  CARD_IMAGE_MIN_SIZE,
  MAX_UPLOAD_SIZE_IN_MEGABYTES,
  uploadImageFormSchema,
} from './uploads.validator';

const uploadsPaths: RouteConfig[] = [
  {
    method: 'post',
    path: '/uploads',
    tags: ['Uploads'],
    security: [{ bearerAuth: [] }],
    summary:
      'Envia uma imagem de carta, capa de álbum, banner (administrador), foto de anúncio e logo da loja (vendedor, pastas listings e avatars) foto de solicitação de catálogo (cliente e vendedor, pasta requests) ou capa de grupo (cliente e vendedor, pasta groups)',
    request: { body: { content: { 'multipart/form-data': { schema: uploadImageFormSchema } } } },
    responses: {
      201: { description: 'Imagem guardada; devolve `{ data: { url, key } }`' },
      400: {
        description: `Tipo de arquivo, pasta ou arquivo ausente; IMAGE_TOO_SMALL: imagem de carta abaixo de ${CARD_IMAGE_MIN_SIZE.width}×${CARD_IMAGE_MIN_SIZE.height} px (CCD106)`,
      },
      401: { description: 'Autenticação necessária' },
      403: {
        description:
          'FORBIDDEN: o vendedor só envia para listings, avatars, groups e requests, e o cliente só para groups e requests',
      },
      413: { description: `Arquivo acima de ${MAX_UPLOAD_SIZE_IN_MEGABYTES} MB` },
    },
  },
];

export function registerUploadsDocs(registry: OpenAPIRegistry): void {
  uploadsPaths.forEach((path) => registry.registerPath(path));
}
