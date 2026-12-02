import { BusinessRuleError } from '@/shared/errors/http-errors';

export class GroupSuspendedError extends BusinessRuleError {
  constructor() {
    super('O grupo está suspenso: dá para ler, mas não para enviar mensagens', 'GROUP_SUSPENDED');
  }
}

export class MessageBlockedError extends BusinessRuleError {
  constructor() {
    super(
      'Mensagem bloqueada: não compartilhe telefone, contato por aplicativo nem pagamento fora da CromoCard',
      'MESSAGE_BLOCKED',
    );
  }
}
