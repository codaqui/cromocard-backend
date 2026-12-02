import { Router } from 'express';

import { parseSingleFile } from '@/domains/uploads/uploads.module';
import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';
import { rateLimitRequests } from '@/shared/middlewares/rate-limit';

import type { AccountDeletionController } from './account-deletion.controller';
import type { ProfileController } from './profile/profile.controller';
import type { UsersController } from './users.controller';

const ownAccountDeletion = [authorize('CUSTOMER', 'SELLER'), rateLimitRequests({ limit: 5 })];

export function createUsersRoutes(
  controller: UsersController,
  profile: ProfileController,
  accountDeletion: AccountDeletionController,
): Router {
  const router = Router();
  const member = authorize('CUSTOMER', 'SELLER');

  router.use(authenticate);
  router.get('/me', profile.getMe);
  router.patch('/me', member, profile.updateMe);
  router.post('/me/avatar', member, parseSingleFile, profile.uploadAvatar);
  router.delete('/me/avatar', member, profile.removeAvatar);
  router.delete('/me', ...ownAccountDeletion, accountDeletion.deleteMe);

  router.use(authorize('ADMIN'));
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:id', controller.getById);
  router.patch('/:id', controller.update);
  router.post('/:id/warn', controller.warn);
  router.post('/:id/suspend', controller.suspend);
  router.post('/:id/block', controller.block);
  router.post('/:id/reactivate', controller.reactivate);
  router.post('/:id/resend-activation', controller.resendActivation);
  router.delete('/:id', controller.remove);

  return router;
}
