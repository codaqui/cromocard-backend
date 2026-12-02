import { describe, expect, it } from 'vitest';

import { GroupStatus } from '@/generated/prisma/enums';

import { availabilityOf, groupAvailability } from './favorite-availability';

describe('disponibilidade do alvo do favorito', () => {
  it('carta e álbum: encontrado fica disponível e o resto é não encontrado', () => {
    expect(availabilityOf(true)).toBe('AVAILABLE');
    expect(availabilityOf(false)).toBe('NOT_FOUND');
  });

  it('CA4: grupo ACTIVE ou WARNED de que o usuário é membro fica disponível', () => {
    expect(groupAvailability({ status: GroupStatus.ACTIVE, isMember: true })).toBe('AVAILABLE');
    expect(groupAvailability({ status: GroupStatus.WARNED, isMember: true })).toBe('AVAILABLE');
  });

  it('CA4: grupo suspenso de que o usuário é membro fica indisponível', () => {
    expect(groupAvailability({ status: GroupStatus.SUSPENDED, isMember: true })).toBe(
      'UNAVAILABLE',
    );
  });

  it('CA4: grupo excluído ou inexistente não é encontrado', () => {
    expect(groupAvailability(null)).toBe('NOT_FOUND');
  });

  it('CA9: a regra de membro vem antes do status, e quem não é membro recebe NOT_MEMBER', () => {
    expect(groupAvailability({ status: GroupStatus.SUSPENDED, isMember: false })).toBe(
      'NOT_MEMBER',
    );
    expect(groupAvailability({ status: GroupStatus.ACTIVE, isMember: false })).toBe('NOT_MEMBER');
  });
});
