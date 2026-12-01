import { catalogSearchService } from '@/domains/catalog/cards/cards.module';
import { publicAlbumsService } from '@/domains/catalog/public-albums/public-albums.module';
import { groupsSearchService } from '@/domains/community/groups-search.module';
import { publicListingsService } from '@/domains/marketplace/listings/public-listings.module';
import { usersSearchService } from '@/domains/users/users-search.module';
import type { DomainModule } from '@/shared/types/domain-module';

import { SearchController } from './search.controller';
import { createSearchRoutes } from './search.routes';
import { SearchService } from './search.service';
import { registerSearchDocs } from './search.swagger';

const service = new SearchService({
  listings: publicListingsService,
  cards: catalogSearchService,
  users: usersSearchService,
  groups: groupsSearchService,
  albums: publicAlbumsService,
});

export const searchModule: DomainModule = {
  basePath: '/search',
  router: createSearchRoutes(new SearchController(service)),
  registerDocs: registerSearchDocs,
};
