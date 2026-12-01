import { AppError } from '@/shared/errors/app-error';

export const QUOTE_FAILURE_MESSAGE =
  'Não foi possível calcular o frete agora. Tente novamente em instantes.';
export const LABEL_FAILURE_MESSAGE =
  'Não foi possível falar com o Melhor Envio agora. Tente novamente em instantes.';

export class ShippingProviderError extends AppError {
  constructor(message = QUOTE_FAILURE_MESSAGE) {
    super({ statusCode: 502, code: 'SHIPPING_PROVIDER_ERROR', message });
  }
}

export class ShippingLabelRejectedError extends AppError {
  constructor(readonly reason: string) {
    super({
      statusCode: 422,
      code: 'SHIPPING_LABEL_REJECTED',
      message: 'O Melhor Envio recusou a etiqueta.',
      details: [{ field: 'reason', message: reason }],
    });
  }
}

/**
 * A etiqueta já foi paga no Melhor Envio, mas um passo seguinte falhou. Quem compra precisa guardar o `labelId`
 * e devolver `failure`, para o retry retomar a mesma etiqueta em vez de pagar outra.
 */
export class LabelPaidError extends Error {
  constructor(
    readonly labelId: string,
    readonly failure: Error,
  ) {
    super(failure.message);
    this.name = 'LabelPaidError';
  }
}

export class InvalidShippingSignatureError extends AppError {
  constructor() {
    super({
      statusCode: 400,
      code: 'INVALID_SIGNATURE',
      message: 'Assinatura do webhook inválida',
    });
  }
}
