import { describe, expect, it } from 'vitest';

import { StoreNameNotEditableError } from './seller-profile.errors';
import type {
  SellerProfileChanges,
  SellerProfileRecord,
  SellerProfileRepository,
} from './seller-profile.repository';
import { SellerProfileService } from './seller-profile.service';
import { UserNotFoundError } from './users.errors';

const SELLER_ID = 'seller-1';

class FakeSellerProfileRepository implements SellerProfileRepository {
  readonly records = new Map<string, SellerProfileRecord>();

  find(userId: string) {
    return Promise.resolve(this.records.get(userId) ?? null);
  }

  update(userId: string, { tradeName, ...profile }: SellerProfileChanges) {
    const record = this.records.get(userId);
    if (!record) return Promise.reject(new Error('sem registro'));
    this.records.set(userId, {
      ...record,
      ...profile,
      tradeName: tradeName ?? record.tradeName,
    });
    return Promise.resolve();
  }
}

function setup(record: Partial<SellerProfileRecord> = {}) {
  const repository = new FakeSellerProfileRepository();
  repository.records.set(SELLER_ID, {
    name: 'Elisa Cartas Raras',
    username: 'elisa.raras',
    tradeName: 'Elisa Cartas Raras',
    isVerified: true,
    bio: 'Vendo cartas raras.',
    avatarUrl: null,
    ...record,
  });
  return { repository, service: new SellerProfileService(repository) };
}

describe('SellerProfileService', () => {
  it('R2: devolve o perfil da loja com o nome do credenciamento', async () => {
    const { service } = setup();

    expect(await service.get(SELLER_ID)).toEqual({
      storeName: 'Elisa Cartas Raras',
      storeNameEditable: true,
      username: 'elisa.raras',
      bio: 'Vendo cartas raras.',
      avatarUrl: null,
    });
  });

  it('CA1: grava nome da loja, bio e logo e devolve o perfil atualizado', async () => {
    const { service } = setup();

    const profile = await service.update(SELLER_ID, {
      storeName: 'Elisa Raras',
      bio: 'Nova bio',
      avatarUrl: 'http://localhost:9000/avatars/seller-1/logo.png',
    });

    expect(profile).toMatchObject({
      storeName: 'Elisa Raras',
      bio: 'Nova bio',
      avatarUrl: 'http://localhost:9000/avatars/seller-1/logo.png',
    });
  });

  it('sem credenciamento, o nome da loja é o nome do usuário e não é editável', async () => {
    const { service } = setup({ tradeName: null, isVerified: false });

    expect(await service.get(SELLER_ID)).toMatchObject({
      storeName: 'Elisa Cartas Raras',
      storeNameEditable: false,
    });
    await expect(service.update(SELLER_ID, { storeName: 'Outro' })).rejects.toBeInstanceOf(
      StoreNameNotEditableError,
    );
  });

  it('sem credenciamento, a bio e o logo continuam editáveis', async () => {
    const { service } = setup({ tradeName: null, isVerified: false });

    expect((await service.update(SELLER_ID, { bio: null })).bio).toBeNull();
  });

  it('usuário inexistente responde 404', async () => {
    const { service } = setup();

    await expect(service.get('outro')).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
