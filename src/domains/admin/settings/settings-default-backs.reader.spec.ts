import { describe, expect, it } from 'vitest';

import type { JsonValue } from './setting-schemas';
import { SettingsDefaultBacksReader, type SettingValues } from './settings-default-backs.reader';

const CATEGORY_ID = '0190a000-0000-7002-865d-549080e0beea';
const BACK_URL = 'http://localhost:3000/uploads/cards/verso.png';

function readerWith(values: Record<string, JsonValue>) {
  const settings: SettingValues = { findValue: (key) => Promise.resolve(values[key]) };
  return new SettingsDefaultBacksReader(settings);
}

describe('SettingsDefaultBacksReader', () => {
  it('CCD106 R9: lê o verso de cada categoria da chave catalog.default_backs', async () => {
    const reader = readerWith({ 'catalog.default_backs': { [CATEGORY_ID]: BACK_URL } });

    expect(await reader.read()).toEqual({ [CATEGORY_ID]: BACK_URL });
  });

  it('sem a chave catalog.default_backs, não há verso padrão, mesmo com outras chaves', async () => {
    const reader = readerWith({ 'home.banner': { [CATEGORY_ID]: BACK_URL } });

    expect(await reader.read()).toEqual({});
  });

  it('valor fora do formato não vira verso padrão', async () => {
    const reader = readerWith({ 'catalog.default_backs': { x: 'não é url' } });

    expect(await reader.read()).toEqual({});
  });
});
