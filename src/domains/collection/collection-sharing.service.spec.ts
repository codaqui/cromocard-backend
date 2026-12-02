import { beforeEach, describe, expect, it } from 'vitest';

import type {
  CollectionSharing,
  CollectionSharingRepository,
} from './collection-sharing.repository';
import { CollectionSharingService } from './collection-sharing.service';
import type { CollectionRepository } from './collection.repository';

type OwnerSharing = Omit<CollectionSharingRepository, 'findPublicOwner'>;

class InMemorySharing implements OwnerSharing {
  readonly rows = new Map<string, CollectionSharing>();
  saves = 0;

  findSharing(collectionId: string): Promise<CollectionSharing> {
    return Promise.resolve({ ...this.rowOf(collectionId) });
  }

  setPublic(collectionId: string, isPublic: boolean): Promise<CollectionSharing> {
    this.rowOf(collectionId).isPublic = isPublic;
    return this.findSharing(collectionId);
  }

  saveShareLink(collectionId: string, shareLink: string): Promise<CollectionSharing> {
    this.saves += 1;
    this.rowOf(collectionId).shareLink = shareLink;
    return this.findSharing(collectionId);
  }

  private rowOf(collectionId: string): CollectionSharing {
    const row = this.rows.get(collectionId);
    if (!row) throw new Error(`coleção ${collectionId} não existe`);
    return row;
  }
}

const collections: Pick<CollectionRepository, 'findOrCreateByUserId'> = {
  findOrCreateByUserId: (userId) =>
    Promise.resolve({ id: `colecao-${userId}`, owner: { name: 'Ana', createdAt: new Date() } }),
};

let sharing: InMemorySharing;
let service: CollectionSharingService;

function givenCollection(userId: string, row: Partial<CollectionSharing> = {}) {
  sharing.rows.set(`colecao-${userId}`, {
    isPublic: true,
    shareLink: null,
    username: 'ana.colecionadora',
    ...row,
  });
}

beforeEach(() => {
  sharing = new InMemorySharing();
  service = new CollectionSharingService({ collections, sharing });
});

describe('CollectionSharingService.getSharing', () => {
  it('R8: lê se a coleção do cliente é pública, o link e o nome de usuário', async () => {
    givenCollection('ana', { isPublic: false });

    await expect(service.getSharing('ana')).resolves.toEqual({
      isPublic: false,
      shareLink: null,
      username: 'ana.colecionadora',
    });
  });
});

describe('CollectionSharingService.updateSharing', () => {
  it('CA12: ligar Coleção pública grava is_public na coleção do cliente', async () => {
    givenCollection('ana', { isPublic: false });

    const result = await service.updateSharing('ana', { isPublic: true });

    expect(result.isPublic).toBe(true);
    expect(sharing.rows.get('colecao-ana')?.isPublic).toBe(true);
  });

  it('R8: desligar mantém o link já gerado', async () => {
    givenCollection('ana', { shareLink: 'ana.colecionadora' });

    await expect(service.updateSharing('ana', { isPublic: false })).resolves.toEqual({
      isPublic: false,
      shareLink: 'ana.colecionadora',
      username: 'ana.colecionadora',
    });
  });
});

describe('CollectionSharingService.generateShareLink', () => {
  it('CA1: com a coleção pública, grava o share_link com o nome de usuário', async () => {
    givenCollection('ana');

    const result = await service.generateShareLink('ana');

    expect(result.shareLink).toBe('ana.colecionadora');
    expect(sharing.rows.get('colecao-ana')?.shareLink).toBe('ana.colecionadora');
  });

  it('CA2: gerar de novo devolve o mesmo link', async () => {
    givenCollection('ana');

    const first = await service.generateShareLink('ana');
    const second = await service.generateShareLink('ana');

    expect(second.shareLink).toBe(first.shareLink);
  });

  it('R3: grava o nome de usuário atual quando o link guardado é de um nome antigo', async () => {
    givenCollection('ana', { shareLink: 'ana.antiga', username: 'ana.nova' });

    await expect(service.generateShareLink('ana')).resolves.toMatchObject({
      shareLink: 'ana.nova',
    });
  });

  it('CA5: com a coleção privada, recusa com 422 COLLECTION_PRIVATE e não grava o link', async () => {
    givenCollection('ana', { isPublic: false });

    await expect(service.generateShareLink('ana')).rejects.toMatchObject({
      statusCode: 422,
      code: 'COLLECTION_PRIVATE',
    });
    expect(sharing.saves).toBe(0);
  });

  it('CA13: sem nome de usuário, recusa com 422 USERNAME_REQUIRED antes de olhar a privacidade', async () => {
    givenCollection('bruno', { isPublic: false, username: null });

    await expect(service.generateShareLink('bruno')).rejects.toMatchObject({
      statusCode: 422,
      code: 'USERNAME_REQUIRED',
    });
    expect(sharing.saves).toBe(0);
  });
});
