import { prisma } from '@/lib/prisma';
import type { DomainModule } from '@/shared/types/domain-module';

import { AddressesController } from './addresses.controller';
import { PrismaAddressesRepository } from './addresses.repository';
import { createAddressesRoutes } from './addresses.routes';
import { AddressesService } from './addresses.service';
import { registerAddressesDocs } from './addresses.swagger';

export const addressesService = new AddressesService(new PrismaAddressesRepository(prisma));

export const addressesModule: DomainModule = {
  basePath: '/me',
  router: createAddressesRoutes(new AddressesController(addressesService)),
  registerDocs: registerAddressesDocs,
};
