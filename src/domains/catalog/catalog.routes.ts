import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';

import { parseSingleFile } from '@/domains/uploads/uploads.module';

import type { CatalogController } from './catalog.controller';

export function createCatalogRoutes(controller: CatalogController): Router {
  const router = Router();

  router.use(authenticate, authorize('ADMIN'));

  router.get('/summary', controller.getSummary);

  router.get('/albums', controller.listAlbums);
  router.post('/albums', controller.createAlbum);
  router.patch('/albums/:id', controller.updateAlbum);
  router.delete('/albums/:id', controller.deleteAlbum);

  router.get('/cards', controller.listCards);
  router.post('/cards', controller.createCard);
  router.get('/cards/duplicates', controller.findCardDuplicates);
  router.post('/cards/:id/publish', controller.publishCard);
  router.patch('/cards/:id', controller.updateCard);
  router.delete('/cards/:id', controller.deleteCard);
  router.post('/cards/bulk-delete', controller.bulkDeleteCards);
  router.post('/cards/import', parseSingleFile, controller.importCards);
  router.get('/cards/import/template', controller.downloadImportTemplate);

  router.get('/categories', controller.listCategories);
  router.post('/categories', controller.createCategory);
  router.patch('/categories/:id', controller.updateCategory);
  router.delete('/categories/:id', controller.deleteCategory);

  router.get('/rarities', controller.listRarities);
  router.get('/languages', controller.listLanguages);

  return router;
}
