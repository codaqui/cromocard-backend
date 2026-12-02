import { z } from '@/lib/zod';

export const GROUP_MESSAGES_PAGE_SIZE = 50;
export const GROUP_MESSAGE_MAX_LENGTH = 2000;

const uuid = z.uuid({ error: 'Identificador inválido.' });

export const groupMessagesQuerySchema = z
  .object({
    cursor: uuid.optional(),
    after: uuid.optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(GROUP_MESSAGES_PAGE_SIZE)
      .default(GROUP_MESSAGES_PAGE_SIZE),
  })
  .refine(({ cursor, after }) => !(cursor && after), {
    error: 'Use cursor ou after, não os dois.',
  });

export const groupRoomSchema = z.object({ groupId: uuid });

export const sendGroupMessageSchema = z.object({
  groupId: uuid,
  content: z
    .string({ error: 'Escreva a mensagem.' })
    .trim()
    .min(1, { error: 'Escreva a mensagem.' })
    .max(GROUP_MESSAGE_MAX_LENGTH, {
      error: `A mensagem tem até ${GROUP_MESSAGE_MAX_LENGTH} caracteres.`,
    }),
});

export type GroupMessagesQuery = z.infer<typeof groupMessagesQuerySchema>;
export type SendGroupMessageInput = z.infer<typeof sendGroupMessageSchema>;
