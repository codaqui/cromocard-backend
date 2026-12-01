import { AppError } from '@/shared/errors/app-error';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/shared/errors/http-errors';

export class UserNotFoundError extends NotFoundError {
  constructor() {
    super('Usuário não encontrado', 'USER_NOT_FOUND');
  }
}

export class EmailAlreadyRegisteredError extends ConflictError {
  constructor() {
    super('Já existe um usuário cadastrado com este e-mail', 'EMAIL_ALREADY_REGISTERED');
  }
}

export class UsernameTakenError extends ConflictError {
  constructor() {
    const message = 'Este nome de usuário já está em uso';
    super(message, 'USERNAME_TAKEN', [{ field: 'username', message }]);
  }
}

export class CpfTakenError extends ConflictError {
  constructor() {
    const message = 'Já existe um usuário cadastrado com este CPF';
    super(message, 'CPF_TAKEN', [{ field: 'cpf', message }]);
  }
}

export class AlreadySuspendedError extends ConflictError {
  constructor() {
    super('Usuário já está suspenso', 'ALREADY_SUSPENDED');
  }
}

export class AlreadyBlockedError extends ConflictError {
  constructor() {
    super('Usuário já está bloqueado', 'ALREADY_BLOCKED');
  }
}

export class AlreadyActivatedError extends ConflictError {
  constructor() {
    super('Este usuário já definiu a senha', 'ALREADY_ACTIVATED');
  }
}

export class NotSuspendedError extends ConflictError {
  constructor() {
    super('Usuário não está suspenso nem bloqueado', 'NOT_SUSPENDED');
  }
}

export class CannotChangeOwnRoleError extends BusinessRuleError {
  constructor() {
    super('Você não pode alterar o papel da própria conta', 'CANNOT_CHANGE_OWN_ROLE');
  }
}

export class CannotSanctionSelfError extends BusinessRuleError {
  constructor() {
    super('Você não pode aplicar sanção à própria conta', 'CANNOT_SANCTION_SELF');
  }
}

export class CannotDeleteSelfError extends BusinessRuleError {
  constructor() {
    super('Você não pode excluir a própria conta', 'CANNOT_DELETE_SELF');
  }
}

export class LastAdminError extends BusinessRuleError {
  constructor() {
    super('A plataforma precisa de ao menos um administrador ativo', 'LAST_ADMIN');
  }
}

/** Índices únicos de `users`, para traduzir o P2002 do driver adapter no campo do formulário. */
export const USERS_UNIQUE_INDEXES = {
  users_email_key: ['email'],
  users_username_key: ['username'],
  users_cpf_key: ['cpf'],
  users_oauth_provider_oauth_id_key: ['oauthProvider', 'oauthId'],
} satisfies Record<string, string[]>;

/** Sem a senha atual ou sem "EXCLUIR" na conta sem senha (CCD052, R7). */
export class ConfirmationRequiredError extends AppError {
  constructor() {
    super({
      statusCode: 400,
      code: 'CONFIRMATION_REQUIRED',
      message: 'Confirme a exclusão com a sua senha atual ou digitando EXCLUIR',
    });
  }
}

/** `422` e não `401`: o frontend tenta renovar a sessão em todo `401` (CCD052, R7). */
export class CurrentPasswordIncorrectError extends BusinessRuleError {
  constructor() {
    super('A senha atual não confere', 'CURRENT_PASSWORD_INCORRECT');
  }
}

export class OrdersInProgressError extends BusinessRuleError {
  constructor() {
    super(
      'Você tem pedidos em andamento. Conclua-os antes de excluir a conta.',
      'ORDERS_IN_PROGRESS',
    );
  }
}

export class SoleGroupAdminError extends BusinessRuleError {
  constructor(groupNames: string[]) {
    super(
      `Passe a administração antes de excluir a conta: ${groupNames.join(', ')}`,
      'SOLE_GROUP_ADMIN',
    );
  }
}
