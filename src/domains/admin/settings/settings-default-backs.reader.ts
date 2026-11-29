import type { PrismaClient } from '@/generated/prisma/client';
import { type DefaultBacks, defaultBacksSchema, SETTING_KEYS } from './setting-schemas';

function parseBacks(raw: string | undefined): DefaultBacks {
  if (!raw) return {};
  try {
    const parsed = defaultBacksSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export class SettingsDefaultBacksReader {
  constructor(private readonly prisma: PrismaClient) {}

  async read(): Promise<DefaultBacks> {
    const setting = await this.prisma.globalSetting.findFirst({
      where: { key: SETTING_KEYS.defaultBacks, deletedAt: null },
      select: { value: true },
    });
    return parseBacks(setting?.value);
  }
}
