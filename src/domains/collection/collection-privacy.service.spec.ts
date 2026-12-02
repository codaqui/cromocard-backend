import { beforeEach, describe, expect, it } from 'vitest';

import type { CollectionPrivacyRepository } from './collection-privacy.repository';
import { CollectionPrivacyService } from './collection-privacy.service';

class InMemoryPrivacyRepository implements CollectionPrivacyRepository {
  rows = new Map<string, boolean>();

  findIsPublic(userId: string): Promise<boolean | null> {
    return Promise.resolve(this.rows.get(userId) ?? null);
  }

  saveIsPublic(userId: string, isPublic: boolean): Promise<boolean> {
    this.rows.set(userId, isPublic);
    return Promise.resolve(isPublic);
  }
}

const OWNER = 'gabriel';
const VISITOR = 'ana';

describe('CollectionPrivacyService', () => {
  let repository: InMemoryPrivacyRepository;
  let service: CollectionPrivacyService;

  beforeEach(() => {
    repository = new InMemoryPrivacyRepository();
    service = new CollectionPrivacyService(repository);
  });

  it('sem coleção, vale o default do DER: privada', async () => {
    await expect(service.get(OWNER)).resolves.toEqual({ isPublic: false });
  });

  it('CA1: desligar "Coleção pública" grava a coleção como privada', async () => {
    repository.rows.set(OWNER, true);

    await expect(service.update(OWNER, { isPublic: false })).resolves.toEqual({ isPublic: false });
    expect(repository.rows.get(OWNER)).toBe(false);
  });

  it('liga a chave mesmo sem a coleção existir ainda', async () => {
    await service.update(OWNER, { isPublic: true });

    await expect(service.get(OWNER)).resolves.toEqual({ isPublic: true });
  });

  describe('isCollectionVisibleTo', () => {
    it('CA2: a coleção privada não aparece para outra pessoa nem para o visitante sem login', async () => {
      repository.rows.set(OWNER, false);

      await expect(service.isCollectionVisibleTo(OWNER, VISITOR)).resolves.toBe(false);
      await expect(service.isCollectionVisibleTo(OWNER, null)).resolves.toBe(false);
    });

    it('o dono sempre vê a própria coleção', async () => {
      await expect(service.isCollectionVisibleTo(OWNER, OWNER)).resolves.toBe(true);
    });

    it('a coleção pública aparece para todos', async () => {
      repository.rows.set(OWNER, true);

      await expect(service.isCollectionVisibleTo(OWNER, null)).resolves.toBe(true);
    });
  });
});
