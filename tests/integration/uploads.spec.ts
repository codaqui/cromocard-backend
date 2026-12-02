import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { signAccessToken } from '@/lib/jwt';

const FOUR_MEGABYTES = 4 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface UploadResponse {
  data: { key: string; url: string };
}

interface ErrorResponse {
  error: string;
  details?: { field: string; message: string }[];
}

function pngImage(sizeInBytes = 64, width = 1200, height = 1600): Buffer {
  const content = Buffer.alloc(sizeInBytes);
  PNG_SIGNATURE.copy(content);
  content.writeUInt32BE(width, 16);
  content.writeUInt32BE(height, 20);
  return content;
}

function textFile(): Buffer {
  return Buffer.from('isto não é uma imagem');
}

const adminToken = signAccessToken({ id: crypto.randomUUID(), role: 'ADMIN' });
const customerToken = signAccessToken({ id: crypto.randomUUID(), role: 'CUSTOMER' });
const sellerToken = signAccessToken({ id: crypto.randomUUID(), role: 'SELLER' });

function postUpload(token?: string) {
  const req = request(createApp({ withUploads: true })).post('/api/v1/uploads');
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
}

describe('POST /api/v1/uploads', () => {
  it('CCD106 CA7: imagem de carta com 800×1000 px responde 400 IMAGE_TOO_SMALL', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'cards')
      .attach('file', pngImage(64, 800, 1000), 'pequena.png');

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).error).toBe('IMAGE_TOO_SMALL');
    expect((res.body as ErrorResponse).details).toEqual([
      { field: 'file', message: 'Mínimo 1200×1600 px' },
    ]);
  });

  it('CCD106 L9: o mínimo vale só para as imagens de carta', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'banners')
      .attach('file', pngImage(64, 800, 1000), 'banner.png');

    expect(res.status).toBe(201);
  });

  it('guarda um PNG e serve o arquivo pela URL devolvida', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'cards')
      .attach('file', pngImage(), 'carta.png');

    const { data } = res.body as UploadResponse;
    expect(res.status).toBe(201);
    expect(data.key).toMatch(/^cards\/.+\.png$/);
    const { pathname } = new URL(data.url);
    const file = await request(createApp({ withUploads: true })).get(pathname);
    expect(file.status).toBe(200);
    expect(file.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('aceita um arquivo de exatamente 4 MB', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'banners')
      .attach('file', pngImage(FOUR_MEGABYTES), 'banner.png');

    expect(res.status).toBe(201);
  });

  it('recusa arquivo acima de 4 MB com 413', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'banners')
      .attach('file', pngImage(FOUR_MEGABYTES + 1), 'banner.png');

    expect(res.status).toBe(413);
    expect((res.body as ErrorResponse).error).toBe('FILE_TOO_LARGE');
  });

  it('recusa arquivo que não é imagem com 400', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'cards')
      .attach('file', textFile(), { filename: 'falsa.png', contentType: 'image/png' });

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).error).toBe('VALIDATION_ERROR');
    expect((res.body as ErrorResponse).details).toEqual([
      { field: 'file', message: 'Envie uma imagem PNG, JPG ou WEBP' },
    ]);
  });

  it('recusa pasta fora da lista com 400', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'documents')
      .attach('file', pngImage(), 'carta.png');

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).details?.[0]?.field).toBe('folder');
  });

  it('recusa requisição sem pasta com 400', async () => {
    const res = await postUpload(adminToken).attach('file', pngImage(), 'carta.png');

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).details?.[0]?.field).toBe('folder');
  });

  it('recusa arquivo em outro campo com 400 e mensagem em português', async () => {
    const res = await postUpload(adminToken)
      .field('folder', 'cards')
      .attach('imagem', pngImage(), 'carta.png');

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).details).toEqual([
      { field: 'imagem', message: 'Envie o arquivo no campo file' },
    ]);
  });

  it('recusa requisição sem arquivo com 400', async () => {
    const res = await postUpload(adminToken).field('folder', 'cards');

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).details?.[0]?.field).toBe('file');
  });

  it('exige autenticação', async () => {
    const res = await postUpload().field('folder', 'cards').attach('file', pngImage(), 'c.png');

    expect(res.status).toBe(401);
  });

  it('CA6: o vendedor envia a foto do anúncio, mas o arquivo acima de 4 MB é recusado', async () => {
    const photo = await postUpload(sellerToken)
      .field('folder', 'listings')
      .attach('file', pngImage(), 'frente.png');
    const tooLarge = await postUpload(sellerToken)
      .field('folder', 'listings')
      .attach('file', pngImage(FOUR_MEGABYTES + 1), 'grande.png');

    expect(photo.status).toBe(201);
    expect((photo.body as UploadResponse).data.key).toMatch(/^listings\/[^/]+\/.+\.png$/);
    expect(tooLarge.status).toBe(413);
  });

  it('CA6: recusa o PDF que o vendedor envia como foto do anúncio com 400', async () => {
    const res = await postUpload(sellerToken)
      .field('folder', 'listings')
      .attach('file', Buffer.from('%PDF-1.7'), {
        filename: 'carta.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).error).toBe('VALIDATION_ERROR');
  });

  it('recusa o vendedor fora da pasta listings com 403', async () => {
    const res = await postUpload(sellerToken)
      .field('folder', 'cards')
      .attach('file', pngImage(), 'c.png');

    expect(res.status).toBe(403);
  });

  it('CCD043 CA1: aceita a capa do grupo do cliente', async () => {
    const res = await postUpload(customerToken)
      .field('folder', 'groups')
      .attach('file', pngImage(), 'capa.png');

    expect(res.status).toBe(201);
  });

  it('recusa o cliente fora das pastas groups e requests com 403', async () => {
    const res = await postUpload(customerToken)
      .field('folder', 'cards')
      .attach('file', pngImage(), 'c.png');

    expect(res.status).toBe(403);
  });

  it('CCD023 R6: o cliente envia a foto da solicitação para a pasta requests', async () => {
    const res = await postUpload(customerToken)
      .field('folder', 'requests')
      .attach('file', pngImage(64, 800, 1000), 'frente.png');

    expect(res.status).toBe(201);
    expect((res.body as UploadResponse).data.key).toMatch(/^requests\/[^/]+\/.+\.png$/);
  });

  it('CCD023 CA5: recusa o PDF que o cliente envia como foto da carta com 400', async () => {
    const res = await postUpload(customerToken)
      .field('folder', 'requests')
      .attach('file', Buffer.from('%PDF-1.7'), {
        filename: 'carta.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
    expect((res.body as ErrorResponse).error).toBe('VALIDATION_ERROR');
  });

  it('CCD023 CA13: recusa a foto de 5 MB do cliente com 413', async () => {
    const res = await postUpload(customerToken)
      .field('folder', 'requests')
      .attach('file', pngImage(5 * 1024 * 1024), 'grande.png');

    expect(res.status).toBe(413);
  });
});

describe('app sem upload (serviço ws)', () => {
  it('não monta a rota de upload', async () => {
    const res = await request(createApp())
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', pngImage(), 'carta.png');

    expect(res.status).toBe(404);
  });
});
