import { type RequestHandler, Router } from 'express';

export function createListRoute(handler: RequestHandler): Router {
  const router = Router();

  router.get('/', handler);

  return router;
}
