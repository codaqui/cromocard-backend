import { beforeEach, describe, expect, it } from 'vitest';

import type {
  FileToStore,
  StorageProvider,
  StoredFile,
} from '@/providers/storage/storage.provider';

import {
  ImageTooSmallError,
  InvalidImageTypeError,
  UploadFolderForbiddenError,
} from './uploads.errors';
import { UploadsService } from './uploads.service';

const pngImage = (width = 1200, height = 1600) => {
  const content = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(content);
  content.writeUInt32BE(width, 16);
  content.writeUInt32BE(height, 20);
  return content;
};
const jpegImage = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const webpImage = () =>
  Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const textFile = () => Buffer.from('isto não é uma imagem');

class FakeStorageProvider implements StorageProvider {
  files: FileToStore[] = [];

  upload(file: FileToStore): Promise<StoredFile> {
    this.files.push(file);
    return Promise.resolve({ key: file.key, url: this.getUrl(file.key) });
  }

  read(key: string): Promise<Buffer | null> {
    return Promise.resolve(this.files.find((file) => file.key === key)?.content ?? null);
  }

  delete(key: string): Promise<void> {
    this.files = this.files.filter((file) => file.key !== key);
    return Promise.resolve();
  }

  getUrl(key: string): string {
    return `http://storage.test/${key}`;
  }
}

describe('UploadsService', () => {
  let storage: FakeStorageProvider;
  let service: UploadsService;

  beforeEach(() => {
    storage = new FakeStorageProvider();
    service = new UploadsService(storage);
  });

  it('guarda um PNG na pasta pedida e devolve a URL e a chave', async () => {
    const result = await service.uploadImage({
      folder: 'cards',
      content: pngImage(),
      uploaderId: 'admin-1',
      uploaderRole: 'ADMIN',
    });

    expect(result.key).toMatch(/^cards\/[0-9a-f-]{36}\.png$/);
    expect(result.url).toBe(`http://storage.test/${result.key}`);
    expect(storage.files[0]?.contentType).toBe('image/png');
  });

  it('usa a extensão do conteúdo do arquivo para JPG e WEBP', async () => {
    const jpg = await service.uploadImage({
      folder: 'albums',
      content: jpegImage(),
      uploaderId: 'admin-1',
      uploaderRole: 'ADMIN',
    });
    const webp = await service.uploadImage({
      folder: 'banners',
      content: webpImage(),
      uploaderId: 'admin-1',
      uploaderRole: 'ADMIN',
    });

    expect(jpg.key).toMatch(/^albums\/.+\.jpg$/);
    expect(webp.key).toMatch(/^banners\/.+\.webp$/);
  });

  it('CA6: o vendedor guarda a foto do anúncio na própria pasta, dentro de listings', async () => {
    const result = await service.uploadImage({
      folder: 'listings',
      content: pngImage(),
      uploaderId: 'seller-1',
      uploaderRole: 'SELLER',
    });

    expect(result.key).toMatch(/^listings\/seller-1\/[0-9a-f-]{36}\.png$/);
  });

  it('CCD023 R6: o cliente guarda a foto da solicitação na própria pasta, sem o mínimo das cartas', async () => {
    const result = await service.uploadImage({
      folder: 'requests',
      content: pngImage(800, 1000),
      uploaderId: 'customer-1',
      uploaderRole: 'CUSTOMER',
    });

    expect(result.key).toMatch(/^requests\/customer-1\/[0-9a-f-]{36}\.png$/);
  });

  it('CCD023 L13: o vendedor também envia foto de solicitação', async () => {
    const result = await service.uploadImage({
      folder: 'requests',
      content: pngImage(),
      uploaderId: 'seller-1',
      uploaderRole: 'SELLER',
    });

    expect(result.key).toMatch(/^requests\/seller-1\//);
  });

  it('recusa o cliente fora da pasta requests sem guardar o arquivo', async () => {
    const upload = {
      folder: 'listings' as const,
      content: pngImage(),
      uploaderId: 'customer-1',
      uploaderRole: 'CUSTOMER' as const,
    };

    await expect(service.uploadImage(upload)).rejects.toThrow(UploadFolderForbiddenError);
    expect(storage.files).toHaveLength(0);
  });

  it('CCD091 CA3: o vendedor guarda o logo da loja na própria pasta, dentro de avatars', async () => {
    const result = await service.uploadImage({
      folder: 'avatars',
      content: pngImage(),
      uploaderId: 'seller-1',
      uploaderRole: 'SELLER',
    });

    expect(result.key).toMatch(/^avatars\/seller-1\/[0-9a-f-]{36}\.png$/);
  });

  it('CCD043 CA1: o cliente guarda a capa do grupo na própria pasta, dentro de groups', async () => {
    const result = await service.uploadImage({
      folder: 'groups',
      content: pngImage(),
      uploaderId: 'customer-1',
      uploaderRole: 'CUSTOMER',
    });

    expect(result.key).toMatch(/^groups\/customer-1\/[0-9a-f-]{36}\.png$/);
  });

  it('CCD043: recusa o cliente fora da pasta groups sem guardar o arquivo', async () => {
    const upload = {
      folder: 'avatars' as const,
      content: pngImage(),
      uploaderId: 'customer-1',
      uploaderRole: 'CUSTOMER' as const,
    };

    await expect(service.uploadImage(upload)).rejects.toThrow(UploadFolderForbiddenError);
    expect(storage.files).toHaveLength(0);
  });

  it('recusa o vendedor em outra pasta sem guardar o arquivo', async () => {
    const upload = {
      folder: 'cards' as const,
      content: pngImage(),
      uploaderId: 'seller-1',
      uploaderRole: 'SELLER' as const,
    };

    await expect(service.uploadImage(upload)).rejects.toThrow(UploadFolderForbiddenError);
    expect(storage.files).toHaveLength(0);
  });

  it('CCD106 CA7: recusa imagem de carta de 800×1000 px sem guardar o arquivo', async () => {
    const upload = {
      folder: 'cards' as const,
      content: pngImage(800, 1000),
      uploaderId: 'admin-1',
      uploaderRole: 'ADMIN' as const,
    };

    await expect(service.uploadImage(upload)).rejects.toThrow(ImageTooSmallError);
    expect(storage.files).toHaveLength(0);
  });

  it('CCD106 L9: recusa imagem de carta cujo tamanho não dá para ler', async () => {
    await expect(
      service.uploadImage({
        folder: 'cards',
        content: jpegImage(),
        uploaderId: 'admin-1',
        uploaderRole: 'ADMIN',
      }),
    ).rejects.toThrow(ImageTooSmallError);
  });

  it('recusa um arquivo que não é PNG, JPG nem WEBP', async () => {
    await expect(
      service.uploadImage({
        folder: 'cards',
        content: textFile(),
        uploaderId: 'admin-1',
        uploaderRole: 'ADMIN',
      }),
    ).rejects.toThrow(InvalidImageTypeError);
    expect(storage.files).toHaveLength(0);
  });

  it('CCD048 CA5: guarda a foto do perfil na pasta avatars do dono, sem tamanho mínimo', async () => {
    const result = await service.uploadAvatar('ana', jpegImage());

    expect(result.key).toMatch(/^avatars\/ana\/[0-9a-f-]+\.jpg$/);
    expect(storage.files[0]?.contentType).toBe('image/jpeg');
  });

  it('CCD048 CA5: recusa um GIF na foto do perfil sem guardar o arquivo', async () => {
    const gif = Buffer.from('GIF89a');

    await expect(service.uploadAvatar('ana', gif)).rejects.toThrow(InvalidImageTypeError);
    expect(storage.files).toHaveLength(0);
  });
});
