import { randomUUID } from 'node:crypto';

import { defaultCategoriesService } from '@/domains/catalog/catalog.module';
import { runInTransaction } from '@/lib/transaction';
import type { DomainModule } from '@/shared/types/domain-module';

import { SettingsController } from './settings.controller';
import { createPublicSettingsRoutes, createSettingsRoutes } from './settings.routes';
import { SettingsService } from './settings.service';
import { settingsStore as store } from './settings-store.module';
import { registerPublicSettingsDocs, registerSettingsDocs } from './settings.swagger';
import { DefaultCategoriesSettingsService } from './settings-default-categories.service';

const settingsService = new SettingsService({ store, runInTransaction, newId: randomUUID });

const settingsController = new SettingsController(
  settingsService,
  new DefaultCategoriesSettingsService({
    store,
    defaultCategories: defaultCategoriesService,
    runInTransaction,
  }),
);

export const settingsModule: DomainModule = {
  basePath: '/admin/settings',
  router: createSettingsRoutes(settingsController),
  registerDocs: registerSettingsDocs,
};

export { store as settingsStore };

export const publicSettingsModule: DomainModule = {
  basePath: '/settings/public',
  router: createPublicSettingsRoutes(settingsController),
  registerDocs: registerPublicSettingsDocs,
};

export { settingsService };
