import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';

import { env } from '@/config/env';
import { httpLogger } from '@/config/logger';
import { LOCAL_UPLOADS_PATH, serveLocalUploads } from '@/providers/storage/local-uploads.static';
import {
  PAYMENTS_WEBHOOK_PATH,
  rawJsonBody,
} from '@/domains/marketplace/payments/payments-webhook.routes';
import { SHIPPING_WEBHOOK_PATH } from '@/domains/marketplace/sales/shipping-webhook.routes';
import { createRoutes } from '@/routes';
import { errorHandler, notFoundHandler } from '@/shared/errors/error-handler';
import { createHealthRoutes, type PingDatabase } from '@/shared/health/health.routes';
import { requestContext } from '@/shared/middlewares/request-context';

export interface AppDeps {
  /** Verifica a conexão com o banco. Os testes passam um falso; os servidores passam o real. */
  pingDatabase?: PingDatabase;
  /** Monta o upload e serve os arquivos locais. Só a API liga; o ws fica sem. */
  withUploads?: boolean;
}

export function createApp(deps: AppDeps = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(requestContext);
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true, exposedHeaders: ['X-Total-Count'] }));
  app.use(PAYMENTS_WEBHOOK_PATH, rawJsonBody);
  app.use(SHIPPING_WEBHOOK_PATH, rawJsonBody);
  app.use(express.json());
  app.use(httpLogger);
  app.use(createHealthRoutes(deps.pingDatabase));
  const withUploads = deps.withUploads ?? false;
  if (withUploads && env.STORAGE_DRIVER === 'local') {
    app.use(LOCAL_UPLOADS_PATH, serveLocalUploads(env.STORAGE_LOCAL_DIR));
  }
  app.use(createRoutes({ withUploads }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
