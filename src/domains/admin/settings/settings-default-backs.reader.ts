import {
  type DefaultBacks,
  type JsonValue,
  parseDefaultBacks,
  SETTING_KEYS,
} from './setting-schemas';

export interface SettingValues {
  findValue(key: string): Promise<JsonValue | undefined>;
}

export class SettingsDefaultBacksReader {
  constructor(private readonly settings: SettingValues) {}

  async read(): Promise<DefaultBacks> {
    return parseDefaultBacks(await this.settings.findValue(SETTING_KEYS.defaultBacks));
  }
}
