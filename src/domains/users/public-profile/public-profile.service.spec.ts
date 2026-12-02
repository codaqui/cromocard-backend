import { beforeEach, describe, expect, it } from 'vitest';

import { ProfileNotFoundError } from './public-profile.errors';
import type { PublicProfileRecord, PublicProfileRepository } from './public-profile.repository';
import { PublicProfileService } from './public-profile.service';

const SELLER_ID = '0190a000-0000-7001-8000-000000000001';

const sellerRecord = (overrides: Partial<PublicProfileRecord> = {}): PublicProfileRecord => ({
  id: SELLER_ID,
  username: 'tiago_trocas',
  role: 'SELLER',
  stripeAccountStatus: 'READY',
  createdAt: new Date('2026-03-04T12:00:00.000Z'),
  location: { city: 'São Paulo', state: 'SP' },
  completedSales: 312,
  activeListings: 1,
  ...overrides,
});

class InMemoryPublicProfiles implements PublicProfileRepository {
  users = new Map<string, PublicProfileRecord>();

  findActiveUser(userId: string): Promise<PublicProfileRecord | null> {
    return Promise.resolve(this.users.get(userId) ?? null);
  }
}

describe('PublicProfileService', () => {
  let repository: InMemoryPublicProfiles;
  let service: PublicProfileService;

  beforeEach(() => {
    repository = new InMemoryPublicProfiles();
    service = new PublicProfileService(repository);
  });

  it('CA4: devolve nome de usuário, cidade e UF e os totais de vendas e anúncios ativos', async () => {
    repository.users.set(SELLER_ID, sellerRecord());

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({
      id: SELLER_ID,
      username: 'tiago_trocas',
      location: { city: 'São Paulo', state: 'SP' },
      completedSales: 312,
      activeListings: 1,
    });
  });

  it('L5, L6: vendedor com a conta Stripe pronta tem os dois selos e o "desde"', async () => {
    repository.users.set(SELLER_ID, sellerRecord());

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({
      isSeller: true,
      payoutVerified: true,
      memberSince: '2026-03-04T12:00:00.000Z',
    });
  });

  it('L5: a conta Stripe que não está pronta não tem o selo de recebimento verificado', async () => {
    repository.users.set(SELLER_ID, sellerRecord({ stripeAccountStatus: 'VERIFYING' }));

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({
      isSeller: true,
      payoutVerified: false,
    });
  });

  it('L10: um cliente aparece sem os selos de vendedor', async () => {
    repository.users.set(
      SELLER_ID,
      sellerRecord({ role: 'CUSTOMER', stripeAccountStatus: null, completedSales: 0 }),
    );

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({
      isSeller: false,
      payoutVerified: false,
      completedSales: 0,
    });
  });

  it('L10: o cliente com conta Stripe pronta continua sem o selo de recebimento verificado', async () => {
    repository.users.set(
      SELLER_ID,
      sellerRecord({ role: 'CUSTOMER', stripeAccountStatus: 'READY' }),
    );

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({
      isSeller: false,
      payoutVerified: false,
    });
  });

  it('R5: sem endereço principal, a localização vem vazia', async () => {
    repository.users.set(SELLER_ID, sellerRecord({ location: null }));

    await expect(service.get(SELLER_ID)).resolves.toMatchObject({ location: null });
  });

  it('CA6: a resposta só tem os campos públicos', async () => {
    repository.users.set(SELLER_ID, sellerRecord());

    const profile = await service.get(SELLER_ID);

    expect(Object.keys(profile).sort()).toEqual([
      'activeListings',
      'completedSales',
      'id',
      'isSeller',
      'location',
      'memberSince',
      'payoutVerified',
      'username',
    ]);
  });

  it('L10: usuário indisponível responde PROFILE_NOT_FOUND', async () => {
    await expect(service.get(SELLER_ID)).rejects.toBeInstanceOf(ProfileNotFoundError);
    await expect(service.get(SELLER_ID)).rejects.toMatchObject({ code: 'PROFILE_NOT_FOUND' });
  });
});
