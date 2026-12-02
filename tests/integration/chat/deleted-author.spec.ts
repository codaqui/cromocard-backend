import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ChatRepository } from '@/domains/chat/chat.repository';
import { prisma } from '@/lib/prisma';

import { ChatFixtures, type TestUser } from './chat-fixtures';

const repository = new ChatRepository(prisma);
const MARKER = `excl${crypto.randomUUID().slice(0, 6)}`;
const fx = new ChatFixtures(MARKER);

let ana: TestUser;
let elisa: TestUser;
let conversationId: string;

beforeAll(async () => {
  ana = await fx.createUser('ana');
  elisa = await fx.createUser('elisa');
  conversationId = await fx.createConversation(ana, elisa);
  const question = await fx.say({
    conversationId,
    author: elisa,
    content: 'Tem a carta?',
    minutesAgo: 2,
  });
  await prisma.message.create({
    data: { conversationId, authorId: ana.id, content: 'Tenho sim', replyToId: question.id },
  });
  await prisma.user.update({ where: { id: elisa.id }, data: { deletedAt: new Date() } });
});

afterAll(() => fx.cleanup());

describe('ChatRepository.listMessages com o autor excluído (CCD052, PostgreSQL real)', () => {
  it('L4: a mensagem e a citação do autor excluído saem como "Usuário excluído", sem o @', async () => {
    const { items } = await repository.listMessages(conversationId, { limit: 20 });
    const fromElisa = items.find(({ author }) => author.id === elisa.id);
    const reply = items.find(({ author }) => author.id === ana.id);

    expect(fromElisa?.author).toEqual({ id: elisa.id, name: 'Usuário excluído', username: null });
    expect(reply?.author.username).toBe(`${MARKER}_ana`);
    expect(reply?.replyTo?.authorUsername).toBeNull();
  });
});
