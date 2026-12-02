import { describe, expect, it } from 'vitest';

import { AddressNotFoundError, PrimaryAddressRequiredError } from './addresses.errors';
import type {
  Address,
  AddressChanges,
  AddressData,
  AddressesRepository,
} from './addresses.repository';
import { AddressesService } from './addresses.service';
import { createAddressBodySchema } from './addresses.validator';

const USER = 'user-1';
const OTHER = 'user-2';

interface StoredAddress extends Address {
  userId: string;
  deleted: boolean;
}

class MemoryAddressesRepository implements AddressesRepository {
  rows: StoredAddress[] = [];
  usedByOrders = new Set<string>();

  listByUser(userId: string): Promise<Address[]> {
    const active = this.active(userId).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    return Promise.resolve(active.map(({ userId: _u, deleted: _d, ...address }) => address));
  }

  findOwned(userId: string, id: string): Promise<Address | null> {
    return Promise.resolve(this.active(userId).find((row) => row.id === id) ?? null);
  }

  create(userId: string, data: AddressData): Promise<Address> {
    this.clearPrimaryWhen(userId, data.isPrimary);
    const address = { ...data, id: `addr-${this.rows.length + 1}` };
    this.rows.push({ ...address, userId, deleted: false });
    return Promise.resolve(address);
  }

  update(userId: string, id: string, changes: AddressChanges): Promise<Address> {
    this.clearPrimaryWhen(userId, changes.isPrimary);
    const row = this.rows.find((stored) => stored.id === id)!;
    Object.assign(row, changes);
    return Promise.resolve(row);
  }

  replace(userId: string, id: string, data: AddressData): Promise<Address> {
    this.rows.find((stored) => stored.id === id)!.deleted = true;
    return this.create(userId, data);
  }

  setPrimary(userId: string, id: string): Promise<void> {
    this.clearPrimaryWhen(userId, true);
    this.rows.find((stored) => stored.id === id)!.isPrimary = true;
    return Promise.resolve();
  }

  softDelete(id: string): Promise<void> {
    this.rows.find((stored) => stored.id === id)!.deleted = true;
    return Promise.resolve();
  }

  isUsedByOrder(id: string): Promise<boolean> {
    return Promise.resolve(this.usedByOrders.has(id));
  }

  private active(userId: string): StoredAddress[] {
    return this.rows.filter((row) => row.userId === userId && !row.deleted);
  }

  private clearPrimaryWhen(userId: string, isPrimary: boolean | undefined): void {
    if (!isPrimary) return;
    this.active(userId).forEach((row) => (row.isPrimary = false));
  }
}

const input = createAddressBodySchema.parse({
  label: 'Studio Campinas',
  zipCode: '13010000',
  street: 'Rua das Flores',
  number: '45',
  neighborhood: 'Centro',
  city: 'Campinas',
  state: 'sp',
});

async function setupWithHomeAndStudio() {
  const repository = new MemoryAddressesRepository();
  const service = new AddressesService(repository);
  const home = await service.create(USER, { ...input, label: 'Casa', number: '1000' });
  const studio = await service.create(USER, input);
  return { repository, service, home, studio };
}

const labelsAndPrimary = (list: Address[]) =>
  list.map(({ label, isPrimary }) => [label, isPrimary]);

describe('AddressesService', () => {
  it('CCD072 CA25 / CCD048 CA24: o primeiro endereço do usuário nasce principal', async () => {
    const service = new AddressesService(new MemoryAddressesRepository());

    const address = await service.create(USER, input);

    expect(address).toMatchObject({
      isPrimary: true,
      zipCode: '13010-000',
      state: 'SP',
      complement: null,
    });
  });

  it('CCD072 CA25: os seguintes não tiram o principal de quem já tem', async () => {
    const { service } = await setupWithHomeAndStudio();

    expect(labelsAndPrimary(await service.list(USER))).toEqual([
      ['Casa', true],
      ['Studio Campinas', false],
    ]);
  });

  it('CA6: o endereço novo marcado como principal tira a marcação do anterior', async () => {
    const { service } = await setupWithHomeAndStudio();

    const office = await service.create(USER, { ...input, label: 'Escritório', isPrimary: true });

    expect(office.isPrimary).toBe(true);
    expect(labelsAndPrimary(await service.list(USER))).toEqual([
      ['Escritório', true],
      ['Casa', false],
      ['Studio Campinas', false],
    ]);
  });

  it('CA8: editar o endereço sem pedido atualiza o próprio registro', async () => {
    const { service, studio } = await setupWithHomeAndStudio();

    const updated = await service.update(USER, studio.id, { complement: 'Sala 14' });

    expect(updated).toMatchObject({ id: studio.id, complement: 'Sala 14' });
  });

  it('CA23: editar o endereço já usado em pedido grava um novo e esconde o original', async () => {
    const { service, repository, home } = await setupWithHomeAndStudio();
    repository.usedByOrders.add(home.id);

    const updated = await service.update(USER, home.id, { number: '1200' });

    expect(updated.id).not.toBe(home.id);
    expect(updated).toMatchObject({ label: 'Casa', number: '1200', isPrimary: true });
    expect(repository.rows.find(({ id }) => id === home.id)).toMatchObject({
      number: '1000',
      deleted: true,
    });
    expect(labelsAndPrimary(await service.list(USER))).toEqual([
      ['Casa', true],
      ['Studio Campinas', false],
    ]);
  });

  it('CA23: salvar o endereço usado em pedido sem mudar os dados de entrega mantém o registro', async () => {
    const { service, repository, studio } = await setupWithHomeAndStudio();
    repository.usedByOrders.add(studio.id);
    const { label, zipCode, street, number, complement, neighborhood, city, state } = studio;
    const sameData = { label, zipCode, street, number, complement, neighborhood, city, state };

    const updated = await service.update(USER, studio.id, { ...sameData, isPrimary: true });

    expect(updated).toMatchObject({ id: studio.id, isPrimary: true });
    expect(repository.rows.filter(({ deleted }) => deleted)).toEqual([]);
  });

  it('CA9: "Tornar Padrão" passa o principal para o secundário', async () => {
    const { service, studio } = await setupWithHomeAndStudio();

    const list = await service.makePrimary(USER, studio.id);

    expect(labelsAndPrimary(list)).toEqual([
      ['Studio Campinas', true],
      ['Casa', false],
    ]);
  });

  it('CA10: remove o endereço secundário, que some da lista', async () => {
    const { service, studio } = await setupWithHomeAndStudio();

    await service.remove(USER, studio.id);

    expect(labelsAndPrimary(await service.list(USER))).toEqual([['Casa', true]]);
  });

  it('CA11: não remove o principal, mesmo sendo o único endereço', async () => {
    const { service, home, studio } = await setupWithHomeAndStudio();
    await service.remove(USER, studio.id);

    await expect(service.remove(USER, home.id)).rejects.toBeInstanceOf(PrimaryAddressRequiredError);
    expect(labelsAndPrimary(await service.list(USER))).toEqual([['Casa', true]]);
  });

  it('CA12: o endereço de outra conta não é encontrado em nenhuma ação', async () => {
    const { service, home } = await setupWithHomeAndStudio();

    await expect(service.update(OTHER, home.id, { number: '1' })).rejects.toBeInstanceOf(
      AddressNotFoundError,
    );
    await expect(service.makePrimary(OTHER, home.id)).rejects.toBeInstanceOf(AddressNotFoundError);
    await expect(service.remove(OTHER, home.id)).rejects.toBeInstanceOf(AddressNotFoundError);
  });
});
