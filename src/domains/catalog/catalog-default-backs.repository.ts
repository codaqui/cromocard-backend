import type { PrismaClient } from '@/generated/prisma/client';
import {
  type DefaultBacks,
  defaultBacksSchema,
  SETTING_KEYS,
} from '@/domains/admin/settings/setting-schemas';

import type { DefaultBacksReader } from './catalog.ports';

function parseBacks(raw: string | undefined): DefaultBacks {
  if (!raw) return {};
  try {
    const parsed = defaultBacksSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export class PrismaDefaultBacksRepository implements DefaultBacksReader {
  constructor(private readonly prisma: PrismaClient) {}

  async read(): Promise<DefaultBacks> {
    const setting = await this.prisma.globalSetting.findFirst({
      where: { key: SETTING_KEYS.defaultBacks, deletedAt: null },
      select: { value: true },
    });
    return parseBacks(setting?.value);
  }
}
