import { ZipCodeUnavailableError } from './zip-code.errors';
import type { ZipCodeAddress, ZipCodeProvider } from './zip-code.provider';

export class FallbackZipCodeProvider implements ZipCodeProvider {
  constructor(
    private readonly primary: ZipCodeProvider,
    private readonly backup: ZipCodeProvider,
  ) {}

  lookup(zipCode: string): Promise<ZipCodeAddress | null> {
    return this.primary.lookup(zipCode).catch((error: unknown) => {
      if (!(error instanceof ZipCodeUnavailableError)) throw error;
      return this.backup.lookup(zipCode);
    });
  }
}
