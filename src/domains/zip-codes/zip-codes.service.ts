import type { ZipCodeAddress, ZipCodeProvider } from '@/providers/zip-code/zip-code.provider';

import { ZipCodeNotFoundError } from './zip-codes.errors';

export class ZipCodesService {
  constructor(private readonly provider: ZipCodeProvider) {}

  async lookup(zipCode: string): Promise<ZipCodeAddress> {
    const address = await this.provider.lookup(zipCode);
    if (!address) throw new ZipCodeNotFoundError();
    return address;
  }
}
