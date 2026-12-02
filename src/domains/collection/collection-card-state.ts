import { CollectionCardStatus } from '@/generated/prisma/enums';

import {
  CardNotOwnedError,
  CardStatusUnchangedError,
  QuantityAlreadyZeroError,
} from './collection.errors';

/** Quantas unidades o cliente tem da carta: `OWNED` com 1, `DUPLICATE` com 2 ou mais e `MISSING` com 0 (L4). */
export interface CardHolding {
  status: CollectionCardStatus;
  quantity: number;
}

export interface StoredMarking extends CardHolding {
  deletedAt: Date | null;
}

export const NOT_HELD: CardHolding = { status: CollectionCardStatus.MISSING, quantity: 0 };

const DUPLICATE_START_QUANTITY = 2;

const MARKED: Record<CollectionCardStatus, CardHolding> = {
  OWNED: { status: CollectionCardStatus.OWNED, quantity: 1 },
  MISSING: NOT_HELD,
  DUPLICATE: { status: CollectionCardStatus.DUPLICATE, quantity: DUPLICATE_START_QUANTITY },
};

/** Sem linha, com a linha excluída ou marcada como faltante, a carta conta como faltante com 0 (L3). */
export function holdingOf(marking: StoredMarking | null): CardHolding {
  const isHeld = marking && !marking.deletedAt && marking.status !== CollectionCardStatus.MISSING;
  return isHeld ? { status: marking.status, quantity: marking.quantity } : NOT_HELD;
}

/**
 * "Possuo" volta a 1 unidade, "Falta" zera sem confirmação e "Repetida" leva a 2, passando por possuo quando a carta
 * faltava (R3, R4, R7, R8); o status atual não se marca de novo (R5, R14, R15).
 */
export function markAs(current: CardHolding, status: CollectionCardStatus): CardHolding {
  if (current.status === status) throw new CardStatusUnchangedError();
  return MARKED[status];
}

/** A quantidade só muda na carta possuída (R8); com 2 unidades ou mais, ela é repetida (R3, L2). */
export function withQuantity(current: CardHolding, quantity: number): CardHolding {
  if (current.status === CollectionCardStatus.MISSING) throw new CardNotOwnedError();
  const status = quantity > 1 ? CollectionCardStatus.DUPLICATE : CollectionCardStatus.OWNED;
  return { status, quantity };
}

function assertHeld(current: CardHolding): void {
  if (current.status === CollectionCardStatus.MISSING) throw new QuantityAlreadyZeroError();
}

/** O "−" tira uma unidade: com 1, a repetida volta a possuída; com 0, a carta fica faltante, sem exclusão (R3, R4, R10). */
export function decrement(current: CardHolding): CardHolding {
  assertHeld(current);
  const quantity = current.quantity - 1;
  return quantity === 0 ? NOT_HELD : withQuantity(current, quantity);
}

/** A lixeira tira todas as unidades e deixa a carta faltante (R3, L3; ADR-086). */
export function removeAll(current: CardHolding): CardHolding {
  assertHeld(current);
  return NOT_HELD;
}
