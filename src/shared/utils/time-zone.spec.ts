import { describe, expect, it } from 'vitest';

import {
  BRASILIA_TIME_ZONE,
  localDateTimeIn,
  monthIn,
  monthsWithin,
  startOfDayIn,
  startOfMonthIn,
} from './time-zone';

describe('time-zone', () => {
  it('acha a meia-noite de Brasília do dia', () => {
    expect(startOfDayIn(new Date('2026-10-29T13:00:00Z'), BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-10-29T03:00:00Z'),
    );
  });

  it('acha a meia-noite de Brasília do primeiro dia do mês, mesmo nas primeiras horas do dia 1 em UTC', () => {
    expect(startOfMonthIn(new Date('2026-12-01T02:00:00Z'), BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-11-01T03:00:00Z'),
    );
    expect(startOfMonthIn(new Date('2026-11-29T20:00:00Z'), BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-11-01T03:00:00Z'),
    );
  });

  it('considera o dia anterior antes das 3h UTC', () => {
    expect(startOfDayIn(new Date('2026-10-29T02:00:00Z'), BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-10-28T03:00:00Z'),
    );
  });

  it('respeita o horário de verão de anos antigos', () => {
    expect(startOfDayIn(new Date('2001-01-15T12:00:00Z'), BRASILIA_TIME_ZONE)).toEqual(
      new Date('2001-01-15T02:00:00Z'),
    );
  });

  it('diz o mês no horário de Brasília', () => {
    expect(monthIn(new Date('2026-11-01T02:00:00Z'), BRASILIA_TIME_ZONE)).toBe('2026-10');
  });

  it('lista os meses de um intervalo, inclusive a virada de ano', () => {
    const range = { from: new Date('2026-11-20T12:00:00Z'), to: new Date('2027-01-05T12:00:00Z') };

    expect(monthsWithin(range, BRASILIA_TIME_ZONE)).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('CA1: lê a data sem fuso do Melhor Envio como a hora de Brasília', () => {
    expect(localDateTimeIn('2026-11-20 14:30:00', BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-11-20T17:30:00Z'),
    );
    expect(localDateTimeIn('2026-11-20T23:15', BRASILIA_TIME_ZONE)).toEqual(
      new Date('2026-11-21T02:15:00Z'),
    );
  });

  it.each(['2026-11-20T14:30:00Z', '20/11/2026 14:30', '2026-13-01 10:00:00', ''])(
    'devolve null para %j, que não é data e hora sem fuso',
    (value) => {
      expect(localDateTimeIn(value, BRASILIA_TIME_ZONE)).toBeNull();
    },
  );

  it('para em 120 meses num intervalo maior que dez anos', () => {
    const range = { from: new Date('2000-01-15T12:00:00Z'), to: new Date('2026-11-15T12:00:00Z') };

    const months = monthsWithin(range, BRASILIA_TIME_ZONE);

    expect(months).toHaveLength(120);
    expect([months[0], months.at(-1)]).toEqual(['2000-01', '2009-12']);
  });
});
