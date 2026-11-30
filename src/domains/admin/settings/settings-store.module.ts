import { auditLogService } from '@/domains/admin/audit-logs/audit-logs.module';
import { prisma } from '@/lib/prisma';

import { PrismaSettingsRepository } from './settings.repository';
import { SettingsStore } from './settings.store';
import { SettingsDefaultBacksReader } from './settings-default-backs.reader';

const settingsStore = new SettingsStore(new PrismaSettingsRepository(prisma), auditLogService);

const defaultBacksReader = new SettingsDefaultBacksReader(settingsStore);

export { defaultBacksReader, settingsStore };
