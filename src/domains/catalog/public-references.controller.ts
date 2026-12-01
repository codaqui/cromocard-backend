import type { Request, Response } from 'express';

import { ok } from '@/shared/utils/http-response';

import type { CatalogReference } from './catalog-references.repository';

export interface ReferencesReader {
  listRarities(): Promise<CatalogReference[]>;
  listLanguages(): Promise<CatalogReference[]>;
}

export class PublicReferencesController {
  constructor(private readonly references: ReferencesReader) {}

  listRarities = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.references.listRarities());
  };

  listLanguages = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.references.listLanguages());
  };
}
