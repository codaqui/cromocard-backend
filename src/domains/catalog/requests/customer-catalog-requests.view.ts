import type { CatalogRequestType, RequestStatus } from '@/generated/prisma/enums';

import type { ReferenceNames } from './catalog-requests.repository';
import { asData, codeOf, itemNameOf, textOf } from './catalog-requests.view';
import type { MyCatalogRequestRecord } from './customer-catalog-requests.repository';

/** Uma solicitação do cliente, como aparece em "Minhas solicitações" (CCD023, R14 e L19). */
export interface MyCatalogRequest {
  id: string;
  code: string;
  type: CatalogRequestType;
  status: RequestStatus;
  name: string;
  number: string | null;
  imageUrl: string | null;
  album: string | null;
  category: string | null;
  createdAt: Date;
}

const IMAGE_KEYS: Partial<Record<CatalogRequestType, string>> = {
  CARD: 'frontImageUrl',
  ALBUM: 'coverUrl',
};

export function toMyRequest(
  record: MyCatalogRequestRecord,
  names: ReferenceNames,
): MyCatalogRequest {
  const data = asData(record.data);
  const textAt = (key?: string) => (key ? (textOf(data[key]) ?? null) : null);
  const nameAt = (key: string) => names.get(textAt(key) ?? '') ?? null;

  return {
    id: record.id,
    code: codeOf(record.id),
    type: record.type,
    status: record.status,
    name: itemNameOf(record.type, data),
    number: textAt('number'),
    imageUrl: textAt(IMAGE_KEYS[record.type]),
    album: nameAt('albumId'),
    category: nameAt('categoryId'),
    createdAt: record.createdAt,
  };
}
