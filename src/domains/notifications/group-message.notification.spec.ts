import { describe, expect, it } from 'vitest';

import { groupMessageNotifications } from './group-message.notification';
import { NEW_MESSAGE_EXCERPT_LENGTH } from './new-message.notification';

const event = {
  group: { id: 'g-1', name: 'Mestres Pokémon' },
  message: { content: 'Alguém tem Charizard?', author: { name: 'Bruno', username: 'bruno.cards' } },
  recipientIds: ['ana', 'carla'],
};

describe('groupMessageNotifications', () => {
  it('CCD044 CA12: um aviso por destinatário, com o grupo, "@autor: trecho" e o link do grupo', () => {
    expect(groupMessageNotifications(event)).toEqual(
      ['ana', 'carla'].map((userId) => ({
        userId,
        type: 'GROUP_MESSAGE',
        title: 'Mestres Pokémon',
        message: '@bruno.cards: Alguém tem Charizard?',
        referenceLink: '/comunidades/g-1',
      })),
    );
  });

  it('sem nome de usuário, usa o nome; sem texto, fica só o autor', () => {
    const [notification] = groupMessageNotifications({
      ...event,
      message: { content: null, author: { name: 'Bruno', username: null } },
    });

    expect(notification?.message).toBe('@Bruno: ');
  });

  it('corta a mensagem longa com reticências', () => {
    const [notification] = groupMessageNotifications({
      ...event,
      message: { ...event.message, content: 'a'.repeat(300) },
    });

    expect(notification?.message).toHaveLength(NEW_MESSAGE_EXCERPT_LENGTH);
    expect(notification?.message.endsWith('…')).toBe(true);
  });
});
