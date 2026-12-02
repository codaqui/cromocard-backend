import { describe, expect, it } from 'vitest';

import { violatesPlatformRules } from './group-message.policy';

describe('violatesPlatformRules', () => {
  it.each([
    'me chama no (11) 98765-4321',
    'meu número é 11987654321',
    'chama no zap que te passo',
    'fala comigo no WhatsApp',
    'manda no telegram',
    'paga no Pix direto',
    'faço transferência pra você',
    'pagamento por fora sai mais barato',
  ])('CA6: bloqueia "%s"', (content) => {
    expect(violatesPlatformRules(content)).toBe(true);
  });

  it.each([
    'Alguém tem Charizard?',
    'Tenho 3 cartas repetidas do álbum 2026',
    'Encontro sábado às 15h',
  ])('deixa passar "%s"', (content) => {
    expect(violatesPlatformRules(content)).toBe(false);
  });
});
