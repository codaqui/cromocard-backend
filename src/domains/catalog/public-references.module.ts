import type { DomainModule } from '@/shared/types/domain-module';

import { catalogService } from './catalog.module';
import { PublicReferencesController } from './public-references.controller';
import { createListRoute } from './public-references.routes';
import { registerLanguagesDocs, registerRaritiesDocs } from './public-references.swagger';

const controller = new PublicReferencesController(catalogService);

export const raritiesModule: DomainModule = {
  basePath: '/rarities',
  router: createListRoute(controller.listRarities),
  registerDocs: registerRaritiesDocs,
};

export const languagesModule: DomainModule = {
  basePath: '/languages',
  router: createListRoute(controller.listLanguages),
  registerDocs: registerLanguagesDocs,
};
