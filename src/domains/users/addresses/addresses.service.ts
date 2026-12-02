import { AddressNotFoundError, PrimaryAddressRequiredError } from './addresses.errors';
import type { Address, AddressData, AddressesRepository } from './addresses.repository';
import type { CreateAddressInput, UpdateAddressInput } from './addresses.validator';

export type { Address } from './addresses.repository';

function withoutId({ id: _id, ...data }: Address): AddressData {
  return data;
}

function changesDeliveryData(
  current: Address,
  { isPrimary: _primary, ...changes }: UpdateAddressInput,
): boolean {
  return Object.entries(changes).some(
    ([field, value]) => current[field as keyof Address] !== value,
  );
}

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

  async create(userId: string, { isPrimary, ...input }: CreateAddressInput): Promise<Address> {
    const existing = await this.repository.listByUser(userId);
    const primary = existing.length === 0 || isPrimary === true;
    return this.repository.create(userId, { ...input, isPrimary: primary });
  }

  async update(userId: string, id: string, changes: UpdateAddressInput): Promise<Address> {
    const current = await this.findOwned(userId, id);
    if (!changesDeliveryData(current, changes) || !(await this.repository.isUsedByOrder(id))) {
      return this.repository.update(userId, id, changes);
    }
    return this.repository.replace(userId, id, { ...withoutId(current), ...changes });
  }

  async makePrimary(userId: string, id: string): Promise<Address[]> {
    await this.findOwned(userId, id);
    await this.repository.setPrimary(userId, id);
    return this.repository.listByUser(userId);
  }

  async remove(userId: string, id: string): Promise<void> {
    const address = await this.findOwned(userId, id);
    if (address.isPrimary) throw new PrimaryAddressRequiredError();
    await this.repository.softDelete(id);
  }
}
