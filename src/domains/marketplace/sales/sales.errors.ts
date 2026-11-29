import { AppError } from '@/shared/errors/app-error';
import { BusinessRuleError } from '@/shared/errors/http-errors';

import type { SenderField } from './sale-sender';

const SENDER_FIELD_MESSAGES: Readonly<Record<SenderField, string>> = {
  cpf: 'Informe o seu CPF no Perfil',
  phone: 'Informe o seu telefone no Perfil',
  address: 'Cadastre o seu endereço principal no Perfil',
};

export class InvalidOrderStatusError extends BusinessRuleError {
  constructor() {
    super('Este pedido não está aguardando envio', 'INVALID_ORDER_STATUS');
  }
}

export class SenderDataRequiredError extends AppError {
  constructor(missing: readonly SenderField[]) {
    super({
      statusCode: 422,
      code: 'SENDER_DATA_REQUIRED',
      message: 'Faltam dados do remetente para gerar a etiqueta',
      details: missing.map((field) => ({ field, message: SENDER_FIELD_MESSAGES[field] })),
    });
  }
}
