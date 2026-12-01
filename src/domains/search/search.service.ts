import type { CatalogCard } from '@/domains/catalog/cards/catalog-search.service';
import type { SearchCatalogQuery } from '@/domains/catalog/cards/cards.validator';
import type { AlbumSearchResult } from '@/domains/catalog/public-albums/public-albums.service';
import type { GroupSearchResult } from '@/domains/community/groups-search.service';
import type { ListPublicListingsQuery } from '@/domains/marketplace/listings/public-listings.validator';
import type { PublicListing } from '@/domains/marketplace/listings/public-listings.view';
import type { UserSearchResult } from '@/domains/users/users-search.service';
import type { Paginated } from '@/shared/utils/pagination';

import type { PublicSearchReader } from './search.contract';
import type { SearchPageQuery, SearchQuery } from './search.validator';

export const SUMMARY_LIMITS = { listings: 4, users: 2, groups: 2, albums: 2 } as const;

export interface SearchReaders {
  listings: { list(query: ListPublicListingsQuery): Promise<Paginated<PublicListing>> };
  cards: { search(query: SearchCatalogQuery): Promise<Paginated<CatalogCard>> };
  users: PublicSearchReader<UserSearchResult>;
  groups: PublicSearchReader<GroupSearchResult>;
  albums: PublicSearchReader<AlbumSearchResult>;
}

export type SearchTab = 'users' | 'groups' | 'albums';

export type SearchTabResult = UserSearchResult | GroupSearchResult | AlbumSearchResult;

export interface SearchSummary {
  listings: PublicListing[];
  users: UserSearchResult[];
  groups: GroupSearchResult[];
  albums: AlbumSearchResult[];
  counts: { cards: number; users: number; groups: number; albums: number };
}

const firstPage = (q: string, pageSize: number) => ({ q, page: 1, pageSize });

export class SearchService {
  constructor(private readonly readers: SearchReaders) {}

  async summary({ q }: SearchQuery): Promise<SearchSummary> {
    const { listings, cards, users, groups, albums } = this.readers;
    const [foundListings, foundCards, foundUsers, foundGroups, foundAlbums] = await Promise.all([
      listings.list({ ...firstPage(q, SUMMARY_LIMITS.listings), sort: '-createdAt' }),
      cards.search(firstPage(q, 1)),
      users.search(firstPage(q, SUMMARY_LIMITS.users)),
      groups.search(firstPage(q, SUMMARY_LIMITS.groups)),
      albums.search(firstPage(q, SUMMARY_LIMITS.albums)),
    ]);
    return {
      listings: foundListings.items,
      users: foundUsers.items,
      groups: foundGroups.items,
      albums: foundAlbums.items,
      counts: {
        cards: foundCards.meta.total,
        users: foundUsers.meta.total,
        groups: foundGroups.meta.total,
        albums: foundAlbums.meta.total,
      },
    };
  }

  searchTab(tab: SearchTab, query: SearchPageQuery): Promise<Paginated<SearchTabResult>> {
    const reader: PublicSearchReader<SearchTabResult> = this.readers[tab];
    return reader.search(query);
  }

  searchCards(query: SearchCatalogQuery): Promise<Paginated<CatalogCard>> {
    return this.readers.cards.search(query);
  }
}
