import cookieParser from 'cookie-parser';
import { Router } from 'express';

import { authenticate } from '@/shared/middlewares/authenticate';
import { authorize } from '@/shared/middlewares/authorize';
import { rateLimitRequests } from '@/shared/middlewares/rate-limit';

import type { AuthController } from './auth.controller';

const loginLimit = { limit: 5 };
const registerLimit = { limit: 10, windowInMinutes: 60 };
const resendLimit = { limit: 3, windowInMinutes: 15, keyByBodyField: 'email' };
const resetLimit = { limit: 10, windowInMinutes: 15 };
const ownAccount = [authenticate, authorize('CUSTOMER', 'SELLER')];

export function createAuthRoutes(controller: AuthController): Router {
  const router = Router();

  router.use(cookieParser());
  router.post(
    '/login',
    rateLimitRequests({ ...loginLimit, keyByBodyField: 'login' }),
    controller.login,
  );
  router.post('/google', rateLimitRequests(loginLimit), controller.loginWithGoogle);
  router.post('/restore', rateLimitRequests(loginLimit), controller.restore);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/register', rateLimitRequests(registerLimit), controller.register);
  router.post('/verify-email', controller.verifyEmail);
  router.post(
    '/verify-email/resend',
    rateLimitRequests(resendLimit),
    controller.resendVerification,
  );
  addPasswordRoutes(router, controller);

  return router;
}

function addPasswordRoutes(router: Router, controller: AuthController): void {
  router.post('/password/forgot', rateLimitRequests(resendLimit), controller.forgotPassword);
  router.post('/password/reset', rateLimitRequests(resetLimit), controller.resetPassword);
  router.get('/password', ...ownAccount, controller.getPasswordStatus);
  router.post(
    '/password/change',
    ...ownAccount,
    rateLimitRequests(resetLimit),
    controller.changePassword,
  );
}
