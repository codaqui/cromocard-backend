import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';

import { API_PREFIX } from '@/config/api';
import { env } from '@/config/env';
import { buildOpenApiDocument } from '@/config/swagger';
import { chatModule } from '@/domains/chat/chat.module';
import {
  contactBlocksModule,
  contactReportsModule,
} from '@/domains/chat/contact-moderation.module';
import { listingContactModule } from '@/domains/chat/listing-contact.module';
import { authModule, authService } from '@/domains/auth/auth.module';
import { cardsModule } from '@/domains/catalog/cards/cards.module';
import { listingDetailModule } from '@/domains/marketplace/listings/listing-detail.module';
import { publicListingsModule } from '@/domains/marketplace/listings/public-listings.module';
import { publicSellersModule } from '@/domains/marketplace/listings/public-sellers.module';
import { addressesModule } from '@/domains/users/addresses/addresses.module';
import {
  myAchievementsModule,
  publicAchievementsModule,
} from '@/domains/users/achievements/achievements.module';
import { publicProfileModule } from '@/domains/users/public-profile/public-profile.module';
import { profileReportsModule } from '@/domains/users/profile-reports/profile-reports.module';
import { sellerProfileModule } from '@/domains/users/seller-profile.module';
import { zipCodesModule } from '@/domains/zip-codes/zip-codes.module';
import { checkoutModule, ordersModule } from '@/domains/marketplace/orders/orders.module';
import { catalogModule } from '@/domains/catalog/catalog.module';
import { publicCategoriesModule } from '@/domains/catalog/public-categories.module';
import {
  cardConditionsModule,
  cardOptionsModule,
} from '@/domains/catalog/card-options/card-options.module';
import { catalogRequestVotesModule } from '@/domains/catalog/requests/catalog-request-votes.module';
import { catalogRequestsModule } from '@/domains/catalog/requests/catalog-requests.module';
import {
  customerCatalogRequestsModule,
  myCatalogRequestsModule,
} from '@/domains/catalog/requests/customer-catalog-requests.module';
import { collectionModule } from '@/domains/collection/collection.module';
import { collectionAlbumDetailModule } from '@/domains/collection/collection-album-detail.module';
import { collectionAlbumResetModule } from '@/domains/collection/collection-album-reset.module';
import {
  collectionAlbumShareModule,
  sharedAlbumsModule,
} from '@/domains/collection/collection-album-share.module';
import { collectionCardMarkingModule } from '@/domains/collection/collection-card-marking.module';
import { collectionCardAddingModule } from '@/domains/collection/collection-card-adding.module';
import { dashboardModule } from '@/domains/admin/dashboard/dashboard.module';
import { financeModule } from '@/domains/admin/finance/finance.module';
import { adminOrdersModule } from '@/domains/admin/orders/admin-orders.module';
import { reportsModule } from '@/domains/admin/reports/reports.module';
import { publicSettingsModule, settingsModule } from '@/domains/admin/settings/settings.module';
import { communityAdminModule } from '@/domains/community/community.module';
import { groupMessagesModule } from '@/domains/community/group-messages/group-messages.module';
import { groupsModule } from '@/domains/community/groups/groups.module';
import { sellerListingsModule } from '@/domains/marketplace/listings/seller-listings.module';
import { salesModule, shippingWebhookModule } from '@/domains/marketplace/sales/sales.module';
import { sellerMetricsModule } from '@/domains/marketplace/seller-metrics/seller-metrics.module';
import { sellerSalesModule } from '@/domains/marketplace/seller-metrics/seller-sales.module';
import { uploadsModule } from '@/domains/uploads/uploads.module';
import { favoritesModule } from '@/domains/notifications/favorites/favorites.module';
import {
  globalNotificationsModule,
  notificationPreferencesModule,
  notificationsModule,
} from '@/domains/notifications/notifications.module';
import {
  connectedAccountsModule,
  paymentsWebhookModule,
} from '@/domains/marketplace/payments/payments.module';
import { createUsersModule } from '@/domains/users/users.module';
import { publicAlbumsModule } from '@/domains/catalog/public-albums/public-albums.module';
import { languagesModule, raritiesModule } from '@/domains/catalog/public-references.module';
import { searchModule } from '@/domains/search/search.module';
import type { DomainModule } from '@/shared/types/domain-module';
import { auditLogsModule } from '@/domains/admin/audit-logs/audit-logs.module';
import { sellerVerificationsModule } from '@/domains/admin/seller-verifications/seller-verifications.module';

const sharedModules: DomainModule[] = [
  authModule,
  myAchievementsModule,
  publicAchievementsModule,
  createUsersModule(authService),
  dashboardModule,
  financeModule,
  adminOrdersModule,
  catalogModule,
  cardsModule,
  cardOptionsModule,
  cardConditionsModule,
  publicCategoriesModule,
  publicListingsModule,
  publicSellersModule,
  searchModule,
  publicAlbumsModule,
  raritiesModule,
  languagesModule,
  listingDetailModule,
  addressesModule,
  publicProfileModule,
  profileReportsModule,
  sellerProfileModule,
  zipCodesModule,
  checkoutModule,
  ordersModule,
  sellerMetricsModule,
  sellerSalesModule,
  catalogRequestsModule,
  catalogRequestVotesModule,
  sharedAlbumsModule,
  customerCatalogRequestsModule,
  myCatalogRequestsModule,
  collectionModule,
  collectionAlbumDetailModule,
  collectionAlbumResetModule,
  collectionAlbumShareModule,
  collectionCardMarkingModule,
  collectionCardAddingModule,
  reportsModule,
  settingsModule,
  publicSettingsModule,
  auditLogsModule,
  communityAdminModule,
  groupsModule,
  groupMessagesModule,
  globalNotificationsModule,
  notificationsModule,
  notificationPreferencesModule,
  favoritesModule,
  sellerVerificationsModule,
  chatModule,
  contactBlocksModule,
  connectedAccountsModule,
  paymentsWebhookModule,
  sellerListingsModule,
  salesModule,
  shippingWebhookModule,
  listingContactModule,
];

export interface RoutesOptions {
  /** Só a API recebe upload; o serviço de tempo real (ws) não monta a rota nem o storage. */
  withUploads: boolean;
}

export function createRoutes({ withUploads }: RoutesOptions): Router {
  const uploadModules = [uploadsModule, contactReportsModule];
  const domainModules = withUploads ? [...sharedModules, ...uploadModules] : sharedModules;
  const routes = Router();

  domainModules.forEach(({ basePath, router }) => routes.use(`${API_PREFIX}${basePath}`, router));
  if (env.NODE_ENV !== 'production') {
    routes.use('/docs', swaggerUi.serve, swaggerUi.setup(buildOpenApiDocument(domainModules)));
  }

  return routes;
}
