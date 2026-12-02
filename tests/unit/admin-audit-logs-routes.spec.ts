import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '@/app';
import { buildOpenApiDocument } from '@/config/swagger';
import { auditLogsModule } from '@/domains/admin/audit-logs/audit-logs.module';
import { listAuditLogsQuerySchema } from '@/domains/admin/audit-logs/audit-logs.validator';
import { signAccessToken } from '@/lib/jwt';

const auditLogsPaths = [
  '/api/v1/admin/audit-logs',
  '/api/v1/admin/audit-logs/summary',
  '/api/v1/admin/audit-logs/export',
  `/api/v1/admin/audit-logs/${crypto.randomUUID()}`,
];

const customerToken = signAccessToken({ id: crypto.randomUUID(), role: 'CUSTOMER' });
const adminToken = signAccessToken({ id: crypto.randomUUID(), role: 'ADMIN' });

describe.each(auditLogsPaths)('rota de logs de auditoria %s', (path) => {
  it('exige autenticação', async () => {
    const res = await request(createApp()).get(path);

    expect(res.status).toBe(401);
  });

  it('CA6: responde 403 para quem não é ADMIN', async () => {
    const res = await request(createApp())
      .get(path)
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
  });
});

describe('validação de logs de auditoria', () => {
  it('recusa ação fora da lista com 400', async () => {
    const res = await request(createApp())
      .get('/api/v1/admin/audit-logs?action=ACAO_INVALIDA')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });

  it('recusa id de detalhe inválido com 400', async () => {
    const res = await request(createApp())
      .get('/api/v1/admin/audit-logs/id-invalido')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('VALIDATION_ERROR');
  });
});

describe('documentação de logs de auditoria', () => {
  it('lista as quatro rotas no Swagger', () => {
    const document = buildOpenApiDocument([auditLogsModule]);

    expect(Object.keys(document.paths ?? {})).toEqual([
      '/admin/audit-logs',
      '/admin/audit-logs/summary',
      '/admin/audit-logs/export',
      '/admin/audit-logs/{id}',
    ]);
  });

  it('aceita filtrar pela alteração de papel e mostra a ação no Swagger', () => {
    const document = buildOpenApiDocument([auditLogsModule]);
    const actionParam = document.paths?.['/admin/audit-logs']?.get?.parameters?.find(
      (param) => 'name' in param && param.name === 'action',
    );

    expect(listAuditLogsQuerySchema.parse({ action: 'USER_ROLE_UPDATED' }).action).toBe(
      'USER_ROLE_UPDATED',
    );
    expect(JSON.stringify(actionParam)).toContain('USER_ROLE_UPDATED');
  });
});
