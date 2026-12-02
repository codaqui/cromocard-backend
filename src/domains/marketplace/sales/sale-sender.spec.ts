import { describe, expect, it } from 'vitest';

import { senderOf } from './sale-sender';
import { elisaSender } from './sales.doubles';

describe('senderOf (CCD109, R5, R20)', () => {
  it('usa o CPF do credenciamento antes do CPF do perfil, e o telefone do perfil antes do credenciamento', () => {
    const { party, missing } = senderOf({
      ...elisaSender,
      sellerVerification: { responsibleCpf: '111.222.333-44', responsiblePhone: '1133334444' },
    });

    expect(missing).toEqual([]);
    expect(party).toMatchObject({
      document: '111.222.333-44',
      phone: '21987654321',
      name: 'Elisa Martins',
    });
  });

  it('cai no telefone do credenciamento quando o perfil não tem', () => {
    const { party } = senderOf({
      ...elisaSender,
      phone: null,
      sellerVerification: { responsibleCpf: '111.222.333-44', responsiblePhone: '1133334444' },
    });

    expect(party?.phone).toBe('1133334444');
  });

  it('CA20: lista o que falta e não monta o remetente', () => {
    const { party, missing, address } = senderOf({
      ...elisaSender,
      cpf: ' ',
      phone: null,
      addresses: [],
    });

    expect(missing).toEqual(['cpf', 'phone', 'address']);
    expect(party).toBeNull();
    expect(address).toBeNull();
  });
});
