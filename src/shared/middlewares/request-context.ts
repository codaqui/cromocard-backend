import { AsyncLocalStorage } from 'node:async_hooks';

import type { RequestHandler } from 'express';

const IP_ADDRESS_MAX_LENGTH = 45;

interface RequestContext {
  ipAddress?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const requestContext: RequestHandler = (req, _res, next) => {
  storage.run({ ipAddress: req.ip?.slice(0, IP_ADDRESS_MAX_LENGTH) }, next);
};

export function currentIpAddress(): string | undefined {
  return storage.getStore()?.ipAddress;
}

export function runWithIpAddress<T>(ipAddress: string, callback: () => T): T {
  return storage.run({ ipAddress }, callback);
}
