import { createZipCodeProvider } from '@/providers/zip-code/zip-code.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { ZipCodesController } from './zip-codes.controller';
import { createZipCodesRoutes } from './zip-codes.routes';
import { ZipCodesService } from './zip-codes.service';
import { registerZipCodesDocs } from './zip-codes.swagger';

const zipCodesController = new ZipCodesController(new ZipCodesService(createZipCodeProvider()));

export const zipCodesModule: DomainModule = {
  basePath: '/zip-codes',
  router: createZipCodesRoutes(zipCodesController),
  registerDocs: registerZipCodesDocs,
};
