import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { escapeLikePattern } from '@/shared/utils/text-search';

import { messageSelect, toMessage, visibleMessages } from './group-message.mapper';
import type { GroupMessageSearchQuery } from './group-message-search.validator';
import { MESSAGE_CONTEXT_SIZE } from './group-message-search.validator';
import type { GroupChatMessage } from './group-messages.types';

export interface SearchPage {
  items: GroupChatMessage[];
  nextCursor: string | null;
  total: number;
}

export interface MessageContext {
  items: GroupChatMessage[];
  olderCursor: string | null;
  newerCursor: string | null;
}

export interface GroupMessageSearchRepository {
  search(groupId: string, query: GroupMessageSearchQuery): Promise<SearchPage>;
  hasMessage(groupId: string, messageId: string): Promise<boolean>;
  findContext(groupId: string, messageId: string): Promise<MessageContext>;
}

const ACCENTED = 'áàâãäéèêëíìîïóòôõöúùûüç';
const PLAIN = 'aaaaaeeeeiiiiooooouuuuc';

const folded = (sql: Prisma.Sql) => Prisma.sql`translate(lower(${sql}), ${ACCENTED}, ${PLAIN})`;

function matchCondition(groupId: string, { q, authorId }: GroupMessageSearchQuery): Prisma.Sql {
  const pattern = `%${escapeLikePattern(q)}%`;
  const author = authorId ? Prisma.sql`AND gm.author_id = ${authorId}::uuid` : Prisma.empty;
  return Prisma.sql`gm.group_id = ${groupId}::uuid AND gm.deleted_at IS NULL
    AND u.deleted_at IS NULL ${author}
    AND ${folded(Prisma.sql`gm.content`)} LIKE ${folded(Prisma.sql`${pattern}`)}`;
}

const cursorCondition = (cursor?: string) =>
  cursor ? Prisma.sql`AND gm.id < ${cursor}::uuid` : Prisma.empty;

export class PrismaGroupMessageSearchRepository implements GroupMessageSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async search(groupId: string, query: GroupMessageSearchQuery): Promise<SearchPage> {
    const from = Prisma.sql`FROM group_messages gm JOIN users u ON u.id = gm.author_id
      WHERE ${matchCondition(groupId, query)}`;
    const [idRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>`SELECT gm.id ${from} ${cursorCondition(query.cursor)}
        ORDER BY gm.id DESC LIMIT ${query.limit + 1}`,
      this.prisma.$queryRaw<[{ total: number }]>`SELECT count(*)::int AS total ${from}`,
    ]);
    const ids = idRows.slice(0, query.limit).map(({ id }) => id);
    const rows = await this.prisma.groupMessage.findMany({
      where: { id: { in: ids } },
      orderBy: { id: 'desc' },
      select: messageSelect,
    });
    const nextCursor = idRows.length > query.limit ? (ids.at(-1) ?? null) : null;
    return { items: rows.map(toMessage), nextCursor, total: countRows[0].total };
  }

  async hasMessage(groupId: string, messageId: string) {
    return (
      (await this.prisma.groupMessage.count({
        where: { ...visibleMessages(groupId), id: messageId },
      })) > 0
    );
  }

  async findContext(groupId: string, messageId: string): Promise<MessageContext> {
    const [older, newer] = await Promise.all([
      this.prisma.groupMessage.findMany({
        where: { ...visibleMessages(groupId), id: { lt: messageId } },
        orderBy: { id: 'desc' },
        take: MESSAGE_CONTEXT_SIZE + 1,
        select: messageSelect,
      }),
      this.prisma.groupMessage.findMany({
        where: { ...visibleMessages(groupId), id: { gte: messageId } },
        orderBy: { id: 'asc' },
        take: MESSAGE_CONTEXT_SIZE + 2,
        select: messageSelect,
      }),
    ]);
    const before = older.slice(0, MESSAGE_CONTEXT_SIZE).reverse();
    const after = newer.slice(0, MESSAGE_CONTEXT_SIZE + 1);
    return {
      items: [...before, ...after].map(toMessage),
      olderCursor: older.length > MESSAGE_CONTEXT_SIZE ? (before[0]?.id ?? null) : null,
      newerCursor: newer.length > MESSAGE_CONTEXT_SIZE + 1 ? (after.at(-1)?.id ?? null) : null,
    };
  }
}
