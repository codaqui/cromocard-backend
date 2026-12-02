import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { UserNotFoundError, UsernameTakenError } from '@/domains/users/users.errors';

import type { MyProfile, ProfileRepository } from './profile.repository';
import { type AvatarStorage, ProfileService } from './profile.service';
import type { UpdateMeInput } from './profile.validator';

function buildProfile(overrides: Partial<MyProfile> = {}): MyProfile {
  return {
    id: 'ana',
    name: 'Ana Colecionadora',
    email: 'ana@cromocard.dev',
    role: 'CUSTOMER',
    status: 'ACTIVE',
    suspendedUntil: null,
    emailVerified: true,
    createdAt: new Date('2026-01-10T12:00:00Z'),
    username: 'ana.tcg',
    phone: null,
    lastLoginAt: null,
    profile: { bio: null, avatarUrl: null },
    ...overrides,
  };
}

function usernameConflict(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: ['username'] },
  });
}

class MemoryProfileRepository implements ProfileRepository {
  takenUsernames = new Set<string>();

  constructor(public rows: MyProfile[] = []) {}

  findMe(userId: string): Promise<MyProfile | null> {
    return Promise.resolve(this.rows.find((row) => row.id === userId) ?? null);
  }

  updateMe(userId: string, { bio, ...account }: UpdateMeInput): Promise<MyProfile> {
    if (account.username && this.takenUsernames.has(account.username)) {
      return Promise.reject(usernameConflict());
    }
    return this.patch(userId, account, bio === undefined ? {} : { bio });
  }

  setAvatarUrl(userId: string, avatarUrl: string | null): Promise<MyProfile> {
    return this.patch(userId, {}, { avatarUrl });
  }

  private patch(userId: string, account: object, profile: object): Promise<MyProfile> {
    const current = this.rows.find((row) => row.id === userId)!;
    const updated = { ...current, ...account, profile: { ...current.profile, ...profile } };
    this.rows = this.rows.map((row) => (row.id === userId ? updated : row));
    return Promise.resolve(updated);
  }
}

const storedAvatars = (): AvatarStorage & { uploads: string[] } => {
  const uploads: string[] = [];
  return {
    uploads,
    uploadAvatar: (userId) => {
      uploads.push(userId);
      return Promise.resolve({ url: `https://cdn.test/avatars/${userId}/nova.jpg` });
    },
  };
};

function setup(rows = [buildProfile()]) {
  const repository = new MemoryProfileRepository(rows);
  const avatars = storedAvatars();
  return { repository, avatars, service: new ProfileService(repository, avatars) };
}

describe('ProfileService', () => {
  it('devolve o perfil com a bio e a foto vazias quando o perfil ainda não existe', async () => {
    const { service } = setup();

    const me = await service.getMe('ana');

    expect(me.profile).toEqual({ bio: null, avatarUrl: null });
  });

  it('não encontra uma conta excluída ou inexistente', async () => {
    const { service } = setup();

    await expect(service.getMe('fantasma')).rejects.toBeInstanceOf(UserNotFoundError);
    await expect(service.updateMe('fantasma', { bio: 'x' })).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });

  it('CA1: grava a bio e devolve o perfil atualizado', async () => {
    const { service } = setup();

    const me = await service.updateMe('ana', { bio: 'Coleciono Pokémon TCG desde criança.' });

    expect(me.profile.bio).toBe('Coleciono Pokémon TCG desde criança.');
  });

  it('CA20: troca o @, e o perfil passa a mostrar o novo', async () => {
    const { service } = setup();

    const me = await service.updateMe('ana', { username: 'ana.cartas' });

    expect(me.username).toBe('ana.cartas');
  });

  it('CA3: @ usado por outra conta, mesmo excluída, vira USERNAME_TAKEN com o campo', async () => {
    const { service, repository } = setup();
    repository.takenUsernames.add('elisa.raras');

    const attempt = service.updateMe('ana', { username: 'elisa.raras' });

    await expect(attempt).rejects.toBeInstanceOf(UsernameTakenError);
    await expect(attempt).rejects.toMatchObject({
      statusCode: 409,
      details: [{ field: 'username' }],
    });
  });

  it('repassa um erro que não é de @ repetido', async () => {
    const { service, repository } = setup();
    repository.updateMe = () => Promise.reject(new Error('banco fora do ar'));

    await expect(service.updateMe('ana', { name: 'Ana' })).rejects.toThrow('banco fora do ar');
  });

  it('CA5: envia a foto para a pasta do dono e grava a URL no perfil', async () => {
    const { service, avatars } = setup();

    const me = await service.uploadAvatar('ana', Buffer.from('jpg'));

    expect(avatars.uploads).toEqual(['ana']);
    expect(me.profile.avatarUrl).toBe('https://cdn.test/avatars/ana/nova.jpg');
  });

  it('CA21: remover a foto deixa o avatar nulo e mantém a bio', async () => {
    const profile = { bio: 'Minha bio', avatarUrl: 'https://cdn.test/a.jpg' };
    const { service } = setup([buildProfile({ profile })]);

    const me = await service.removeAvatar('ana');

    expect(me.profile).toEqual({ bio: 'Minha bio', avatarUrl: null });
  });

  it('não envia foto de uma conta que não existe', async () => {
    const { service, avatars } = setup();

    await expect(service.uploadAvatar('fantasma', Buffer.from('jpg'))).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
    await expect(service.removeAvatar('fantasma')).rejects.toBeInstanceOf(UserNotFoundError);
    expect(avatars.uploads).toEqual([]);
  });
});
