import { AddressNotFoundError } from './addresses.errors';
import type { Address, AddressesRepository } from './addresses.repository';
import type { CreateAddressInput } from './addresses.validator';

export type { Address } from './addresses.repository';

export class AddressesService {
  constructor(private readonly repository: AddressesRepository) {}

  list(userId: string): Promise<Address[]> {
    return this.repository.listByUser(userId);
  }

  async findOwned(userId: string, id: string): Promise<Address> {
    const address = await this.repository.findOwned(userId, id);
    if (!address) throw new AddressNotFoundError();
    return address;
  }

  async create(userId: string, input: CreateAddressInput): Promise<Address> {
    const existing = await this.repository.listByUser(userId);
    return this.repository.create(userId, { ...input, isPrimary: existing.length === 0 });
  }
}
