import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';

import {
  adminUpdateUserSchema,
  blockUserSchema,
  createUserSchema,
  deleteMeSchema,
  listUsersQuerySchema,
  reasonSchema,
  suspendUserSchema,
  updateUserSchema,
  warnUserSchema,
} from './users.validator';

const tags = ['Usuários'];
const security = [{ bearerAuth: [] }];

const usersPaths: RouteConfig[] = [
  {
    method: 'get',
    path: '/users',
    tags,
    security,
    summary: 'Lista os usuários (administrador)',
    request: { query: listUsersQuerySchema },
    responses: {
      200: { description: 'Lista paginada de usuários' },
      403: { description: 'Apenas administradores' },
    },
  },
  {
    method: 'get',
    path: '/users/me',
    tags,
    security,
    summary: 'Retorna os dados do usuário logado',
    responses: { 200: { description: 'Dados do usuário' } },
  },
  {
    method: 'patch',
    path: '/users/me',
    tags,
    security,
    summary: 'Atualiza os dados do usuário logado',
    request: { body: { content: { 'application/json': { schema: updateUserSchema } } } },
    responses: {
      200: { description: 'Usuário atualizado' },
      400: { description: 'Dados inválidos' },
    },
  },
  {
    method: 'delete',
    path: '/users/me',
    tags,
    security,
    summary:
      'Exclui a conta do usuário logado (soft delete com reativação, CCD052): confirma com a senha atual ou, na conta sem senha, com EXCLUIR; encerra os anúncios e revoga as sessões',
    request: { body: { content: { 'application/json': { schema: deleteMeSchema } } } },
    responses: {
      204: { description: 'Conta excluída' },
      400: { description: 'CONFIRMATION_REQUIRED: sem a senha atual ou sem EXCLUIR' },
      401: { description: 'Sem login' },
      403: { description: 'Administrador não exclui a própria conta' },
      422: {
        description:
          'CURRENT_PASSWORD_INCORRECT, ORDERS_IN_PROGRESS (pedido pago, enviado ou entregue) ou SOLE_GROUP_ADMIN',
      },
    },
  },
  {
    method: 'post',
    path: '/users',
    tags,
    security,
    summary:
      'Cadastra um usuário, com @, CPF e telefone opcionais (administrador); envia o convite por e-mail quando sendActivation não for false',
    request: { body: { content: { 'application/json': { schema: createUserSchema } } } },
    responses: {
      201: { description: 'Usuário cadastrado' },
      400: { description: 'Dados inválidos' },
      403: { description: 'Apenas administradores' },
      409: { description: 'E-mail, nome de usuário ou CPF já cadastrado' },
    },
  },
  {
    method: 'get',
    path: '/users/{id}',
    tags,
    security,
    summary:
      'Retorna os dados de um usuário, com endereços e ações administrativas (administrador)',
    responses: {
      200: { description: 'Dados do usuário, endereços e as últimas ações administrativas' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
    },
  },
  {
    method: 'patch',
    path: '/users/{id}',
    tags,
    security,
    summary:
      'Edita nome, e-mail, papel, @, CPF ou telefone de um usuário (administrador); enviar null em @/CPF/telefone apaga o dado',
    request: { body: { content: { 'application/json': { schema: adminUpdateUserSchema } } } },
    responses: {
      200: { description: 'Usuário atualizado' },
      400: { description: 'Dados inválidos' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      409: { description: 'E-mail, nome de usuário ou CPF já cadastrado' },
      422: { description: 'Não pode alterar o próprio papel ou rebaixar o último administrador' },
    },
  },
  {
    method: 'post',
    path: '/users/{id}/warn',
    tags,
    security,
    summary: 'Advertir um usuário, sem mudar o status (administrador)',
    request: { body: { content: { 'application/json': { schema: warnUserSchema } } } },
    responses: {
      201: { description: 'Advertência registrada' },
      400: { description: 'Justificativa obrigatória' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      422: { description: 'Não pode advertir a própria conta' },
    },
  },
  {
    method: 'post',
    path: '/users/{id}/suspend',
    tags,
    security,
    summary: 'Suspende um usuário, com prazo opcional de 3, 7, 15 ou 30 dias (administrador)',
    request: { body: { content: { 'application/json': { schema: suspendUserSchema } } } },
    responses: {
      200: { description: 'Usuário suspenso' },
      400: { description: 'Justificativa obrigatória' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      409: { description: 'Usuário já está suspenso' },
      422: { description: 'Não pode suspender a própria conta ou o último administrador' },
    },
  },
  {
    method: 'post',
    path: '/users/{id}/block',
    tags,
    security,
    summary: 'Bane um usuário definitivamente (administrador)',
    request: { body: { content: { 'application/json': { schema: blockUserSchema } } } },
    responses: {
      200: { description: 'Usuário bloqueado' },
      400: { description: 'Justificativa obrigatória' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      409: { description: 'Usuário já está bloqueado' },
      422: { description: 'Não pode bloquear a própria conta ou o último administrador' },
    },
  },
  {
    method: 'post',
    path: '/users/{id}/reactivate',
    tags,
    security,
    summary: 'Reativa um usuário suspenso ou bloqueado, sem motivo (administrador)',
    responses: {
      200: { description: 'Usuário reativado' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      409: { description: 'Usuário não está suspenso nem bloqueado' },
    },
  },
  {
    method: 'post',
    path: '/users/{id}/resend-activation',
    tags,
    security,
    summary: 'Reenvia o link de ativação por e-mail (administrador)',
    responses: {
      202: { description: 'Link reenviado' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      409: { description: 'Usuário já definiu a senha' },
    },
  },
  {
    method: 'delete',
    path: '/users/{id}',
    tags,
    security,
    summary: 'Exclui um usuário (administrador, soft delete)',
    request: { body: { content: { 'application/json': { schema: reasonSchema } } } },
    responses: {
      204: { description: 'Usuário excluído' },
      403: { description: 'Apenas administradores' },
      404: { description: 'Usuário não encontrado' },
      422: { description: 'Não pode excluir a própria conta ou o último administrador' },
    },
  },
];

export function registerUsersDocs(registry: OpenAPIRegistry): void {
  usersPaths.forEach((path) => registry.registerPath(path));
}
