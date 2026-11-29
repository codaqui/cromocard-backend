import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaGlobalNotificationsRepository } from '@/domains/notifications/global-notifications.repository';
import type { NotificationEvent } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

const createdUserIds: string[] = [];
let sender: string;

async function createCustomer(name: string) {
  const user = await prisma.user.create({
    data: { name, email: `${name}-${crypto.randomUUID()}@cromocard.dev`, role: 'CUSTOMER' },
  });
  createdUserIds.push(user.id);
  return user.id;
}

function prefer(userId: string, event: NotificationEvent, deletedAt: Date | null = null) {
  return prisma.notificationPreference.create({
    data: { userId, event, inApp: false, email: false, deletedAt },
  });
}

beforeAll(async () => {
  sender = await createCustomer('remetente');
});

afterAll(async () => {
  await prisma.notificationPreference.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe('destinatários do disparo global com a chave geral (CCD053 CA23, ADR-074)', () => {
  it('só a chave geral ativa desliga o site e o e-mail; a restaurada e a de um evento não', async () => {
    const noChoice = await createCustomer('sem-escolha');
    const globalOff = await createCustomer('chave-desligada');
    const globalRestored = await createCustomer('chave-restaurada');
    const oneEventOff = await createCustomer('so-um-evento');
    await prefer(globalOff, 'ALL');
    await prefer(globalRestored, 'ALL', new Date());
    await prefer(oneEventOff, 'DIRECT_MESSAGES');

    const recipients = await new PrismaGlobalNotificationsRepository(prisma).findRecipients(
      'ALL',
      sender,
      new Date(),
    );
    const channelsOf = (id: string) => {
      const found = recipients.find((recipient) => recipient.id === id);
      return found && { inApp: found.wantsInApp, email: found.wantsEmail };
    };

    expect(channelsOf(noChoice)).toEqual({ inApp: true, email: true });
    expect(channelsOf(globalOff)).toEqual({ inApp: false, email: false });
    expect(channelsOf(globalRestored)).toEqual({ inApp: true, email: true });
    expect(channelsOf(oneEventOff)).toEqual({ inApp: true, email: true });
    expect(channelsOf(sender)).toBeUndefined();
  });
});
