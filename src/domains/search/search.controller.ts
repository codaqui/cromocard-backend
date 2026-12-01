import type { Request, Response } from 'express';

import { searchCatalogQuerySchema } from '@/domains/catalog/cards/cards.validator';
import { ok, paginated } from '@/shared/utils/http-response';

import type { SearchService, SearchTab } from './search.service';
import { searchPageQuerySchema, searchQuerySchema } from './search.validator';

export class SearchController {
  constructor(private readonly service: SearchService) {}

  summary = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.summary(searchQuerySchema.parse(req.query)));
  };

  tab =
    (tab: SearchTab) =>
    async (req: Request, res: Response): Promise<void> => {
      const { items, meta } = await this.service.searchTab(
        tab,
        searchPageQuerySchema.parse(req.query),
      );
      paginated(res, items, meta);
    };

  cards = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.searchCards(
      searchCatalogQuerySchema.parse(req.query),
    );
    paginated(res, items, meta);
  };
}
