import { BusinessRuleError } from '@/shared/errors/http-errors';

export class StoreNameNotEditableError extends BusinessRuleError {
  constructor() {
    super(
      'O nome da loja só pode ser alterado depois do credenciamento de vendedor',
      'STORE_NAME_NOT_EDITABLE',
    );
  }
}
