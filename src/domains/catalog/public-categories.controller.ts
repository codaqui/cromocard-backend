import type { Request, Response } from 'express';

import { ok } from '@/shared/utils/http-response';

import type { DefaultCategory } from './catalog-default-categories.repository';

export interface DefaultCategoriesReader {
  listDefaultsUncounted(): Promise<DefaultCategory[]>;
}

export class PublicCategoriesController {
  constructor(private readonly categories: DefaultCategoriesReader) {}

  listDefaults = async (_req: Request, res: Response): Promise<void> => {
    const defaults = await this.categories.listDefaultsUncounted();
    ok(
      res,
      defaults.map(({ id, name, slug }) => ({ id, name, slug })),
    );
  };
}
