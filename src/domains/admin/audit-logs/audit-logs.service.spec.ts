import { beforeEach, describe, expect, it } from 'vitest';

import { runWithIpAddress } from '@/shared/middlewares/request-context';
import { DAY_IN_MS } from '@/shared/utils/time-zone';

import {
  AuditLogNotFoundError,
  InvalidAuditLogError,
  NoAuditLogsToExportError,
  TooManyAuditLogsToExportError,
} from './audit-logs.errors';
import {
  type AuditLogEntry,
  type AuditLogListResult,
  type AuditLogPeriod,
  type AuditLogRepository,
  type NewAuditLog,
} from './audit-logs.repository';
import { AuditLogService, EXPORT_LIMIT } from './audit-logs.service';
import {
  AUDIT_LOG_PRESETS,
  type AuditLogFilters,
  type ListAuditLogsQuery,
  type RecordAuditLogInput,
  parseAuditLogFromDate,
  parseAuditLogToDate,
} from './audit-logs.validator';

function matchesFilters(log: AuditLogEntry, filters: AuditLogFilters): boolean {
  const presetActions: readonly string[] = filters.preset ? AUDIT_LOG_PRESETS[filters.preset] : [];
  const checks = [
    !filters.adminId || log.adminId === filters.adminId,
    !filters.action || log.action === filters.action,
    !filters.preset || presetActions.includes(log.action),
    !filters.entityType || log.entityType === filters.entityType,
    !filters.entityId || log.entityId === filters.entityId,
    !filters.ip || log.ipAddress === filters.ip,
    !filters.from || log.createdAt >= parseAuditLogFromDate(filters.from),
    !filters.to || log.createdAt <= parseAuditLogToDate(filters.to),
  ];
  return checks.every(Boolean);
}

class InMemoryAuditLogRepository implements AuditLogRepository {
  auditLogs: AuditLogEntry[] = [];
  admins = new Map<string, { id: string; name: string }>();

  create(auditLog: NewAuditLog): Promise<AuditLogEntry> {
    const admin = this.admins.get(auditLog.adminId) ?? {
      id: auditLog.adminId,
      name: 'Admin Padrão',
    };

    const entry: AuditLogEntry = {
      id: crypto.randomUUID(),
      entityId: null,
      createdAt: new Date(),
      ...auditLog,
      admin,
      details: auditLog.details ?? null,
      ipAddress: auditLog.ipAddress ?? null,
    };
    this.auditLogs.push(entry);
    return Promise.resolve(entry);
  }

  private filtered(filters: AuditLogFilters): AuditLogEntry[] {
    return this.auditLogs
      .filter((log) => matchesFilters(log, filters))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  findMany(filters: ListAuditLogsQuery): Promise<AuditLogListResult> {
    const filtered = this.filtered(filters);
    const start = (filters.page - 1) * filters.pageSize;
    const items = filtered.slice(start, start + filters.pageSize);

    return Promise.resolve({ items, total: filtered.length });
  }

  count(filters: AuditLogFilters): Promise<number> {
    return Promise.resolve(this.filtered(filters).length);
  }

  findAll(filters: AuditLogFilters): Promise<AuditLogEntry[]> {
    return Promise.resolve(this.filtered(filters));
  }

  countSince(since: Date): Promise<number> {
    const count = this.auditLogs.filter((log) => log.createdAt >= since).length;
    return Promise.resolve(count);
  }

  countBetween({ from, to }: AuditLogPeriod): Promise<number> {
    const inPeriod = this.auditLogs.filter((log) => log.createdAt >= from && log.createdAt < to);
    return Promise.resolve(inPeriod.length);
  }

  findById(id: string): Promise<AuditLogEntry | null> {
    const log = this.auditLogs.find((item) => item.id === id) ?? null;
    return Promise.resolve(log);
  }
}

function buildInput(overrides: Partial<RecordAuditLogInput> = {}): RecordAuditLogInput {
  return {
    adminId: crypto.randomUUID(),
    action: 'USER_SUSPENDED',
    entityType: 'USER',
    entityId: crypto.randomUUID(),
    reason: 'Spam repetido no grupo',
    ...overrides,
  };
}

describe('AuditLogService', () => {
  let repository: InMemoryAuditLogRepository;
  let service: AuditLogService;

  beforeEach(() => {
    repository = new InMemoryAuditLogRepository();
    service = new AuditLogService(repository);
  });

  it('grava a ação com o motivo em details', async () => {
    const input = buildInput();

    const entry = await service.record(input);

    expect(entry).toMatchObject({
      adminId: input.adminId,
      action: 'USER_SUSPENDED',
      entityType: 'USER',
      entityId: input.entityId,
      details: { reason: 'Spam repetido no grupo' },
    });
    expect(repository.auditLogs).toHaveLength(1);
  });

  it('junta o motivo aos valores de antes e depois', async () => {
    const entry = await service.record(
      buildInput({ details: { before: { role: 'CUSTOMER' }, after: { role: 'ADMIN' } } }),
    );

    expect(entry.details).toEqual({
      before: { role: 'CUSTOMER' },
      after: { role: 'ADMIN' },
      reason: 'Spam repetido no grupo',
    });
  });

  it('grava sem details quando a ação não tem motivo nem valores', async () => {
    const entry = await service.record(buildInput({ action: 'ALBUM_CREATED', reason: undefined }));

    expect(entry.details).toBeNull();
  });

  it('grava só os details quando a ação não exige motivo', async () => {
    const entry = await service.record(
      buildInput({ action: 'EXPORT_REPORT', reason: undefined, details: { format: 'CSV' } }),
    );

    expect(entry.details).toEqual({ format: 'CSV' });
  });

  it('grava a alteração de papel com o papel anterior e o novo, sem exigir motivo', async () => {
    const entry = await service.record(
      buildInput({
        action: 'USER_ROLE_UPDATED',
        reason: undefined,
        details: { previousRole: 'CUSTOMER', newRole: 'ADMIN' },
      }),
    );

    expect(entry.action).toBe('USER_ROLE_UPDATED');
    expect(entry.details).toEqual({ previousRole: 'CUSTOMER', newRole: 'ADMIN' });
  });

  it('remove os espaços do motivo', async () => {
    const entry = await service.record(buildInput({ reason: '  Conteúdo ofensivo  ' }));

    expect(entry.details).toEqual({ reason: 'Conteúdo ofensivo' });
  });

  it('recusa gravar sem adminId', async () => {
    await expect(service.record(buildInput({ adminId: '' }))).rejects.toThrow(InvalidAuditLogError);
    expect(repository.auditLogs).toHaveLength(0);
  });

  it('recusa ação que exige motivo sem o motivo', async () => {
    await expect(
      service.record(buildInput({ action: 'GROUP_DELETED', reason: undefined })),
    ).rejects.toThrow(InvalidAuditLogError);
  });

  it('recusa motivo com menos de 3 caracteres', async () => {
    await expect(service.record(buildInput({ reason: 'ok' }))).rejects.toThrow(
      InvalidAuditLogError,
    );
  });

  it('recusa motivo com mais de 500 caracteres', async () => {
    await expect(service.record(buildInput({ reason: 'a'.repeat(501) }))).rejects.toThrow(
      InvalidAuditLogError,
    );
  });

  it('recusa ação fora da lista fechada', async () => {
    const input = { ...buildInput(), action: 'USER_HACKED' } as unknown as RecordAuditLogInput;

    await expect(service.record(input)).rejects.toThrow(InvalidAuditLogError);
  });

  it('CCD111 CA4: grava o cancelamento com reembolso do pedido com o motivo e o reembolso', async () => {
    const orderId = crypto.randomUUID();

    const entry = await service.record(
      buildInput({
        action: 'ORDER_REFUNDED',
        entityType: 'ORDER',
        entityId: orderId,
        reason: 'Carta chegou danificada',
        details: { refundId: 're_123', amount: '1788.40' },
      }),
    );

    expect(entry).toMatchObject({
      action: 'ORDER_REFUNDED',
      entityType: 'ORDER',
      entityId: orderId,
    });
    expect(entry.details).toEqual({
      refundId: 're_123',
      amount: '1788.40',
      reason: 'Carta chegou danificada',
    });
  });

  it('CCD111 R9: recusa o cancelamento com reembolso sem o motivo', async () => {
    await expect(
      service.record(
        buildInput({ action: 'ORDER_REFUNDED', entityType: 'ORDER', reason: undefined }),
      ),
    ).rejects.toThrow(InvalidAuditLogError);
    expect(repository.auditLogs).toHaveLength(0);
  });

  it('CCD111 CA6: grava a liberação do pagamento sem exigir motivo, com a transferência e os valores', async () => {
    const entry = await service.record(
      buildInput({
        action: 'ORDER_PAYMENT_RELEASED',
        entityType: 'ORDER',
        reason: undefined,
        details: { transferId: 'tr_123', platformFee: '87.50', netAmount: '1662.50' },
      }),
    );

    expect(entry.action).toBe('ORDER_PAYMENT_RELEASED');
    expect(entry.details).toEqual({
      transferId: 'tr_123',
      platformFee: '87.50',
      netAmount: '1662.50',
    });
  });

  describe('list e getById', () => {
    it('lista registros ordenados do mais recente ao mais antigo, trazendo createdAt, nome do admin excluído e total de 30 dias (CA1, CA5)', async () => {
      const deletedAdminId = crypto.randomUUID();
      repository.admins.set(deletedAdminId, { id: deletedAdminId, name: 'Moderador Excluído' });

      const oldLog = await service.record(buildInput({ adminId: deletedAdminId }));
      oldLog.createdAt = new Date(Date.now() - 40 * DAY_IN_MS);

      const recentLog = await service.record(
        buildInput({ adminId: deletedAdminId, action: 'GROUP_DELETED', reason: 'Grupo inativo' }),
      );

      const result = await service.list({ page: 1, pageSize: 20 });

      expect(result.items).toHaveLength(2);
      expect(result.items[0]?.id).toBe(recentLog.id);
      expect(result.items[0]?.createdAt).toBeInstanceOf(Date);
      expect(result.items[0]?.admin).toEqual({ id: deletedAdminId, name: 'Moderador Excluído' });
      expect(result.items[0]?.reason).toBe('Grupo inativo');
      expect(result.meta).toEqual({
        page: 1,
        pageSize: 20,
        total: 2,
        totalPages: 1,
        last30Days: 1,
      });
    });

    it('filtra registros por adminId, action, entityType, entityId e período no fuso de Brasília (CA2)', async () => {
      const targetAdminId = crypto.randomUUID();
      const targetEntityId = crypto.randomUUID();

      await service.record(buildInput({ action: 'USER_SUSPENDED' }));
      const matching = await service.record(
        buildInput({
          adminId: targetAdminId,
          action: 'GROUP_DELETED',
          entityType: 'GROUP',
          entityId: targetEntityId,
          reason: 'Violação de regras',
        }),
      );
      matching.createdAt = new Date('2026-11-07T15:00:00.000Z');

      const result = await service.list({
        page: 1,
        pageSize: 10,
        adminId: targetAdminId,
        action: 'GROUP_DELETED',
        entityType: 'GROUP',
        entityId: targetEntityId,
        from: '2026-11-07',
        to: '2026-11-07',
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.id).toBe(matching.id);
    });

    it('retorna os detalhes completos de um registro existente (CA3)', async () => {
      const created = await service.record(
        buildInput({
          details: { before: { status: 'ACTIVE' }, after: { status: 'SUSPENDED' } },
          reason: 'Fraude comprovada',
        }),
      );

      const detail = await service.getById(created.id);

      expect(detail.id).toBe(created.id);
      expect(detail.details).toEqual({
        before: { status: 'ACTIVE' },
        after: { status: 'SUSPENDED' },
        reason: 'Fraude comprovada',
      });
    });

    it('lança AuditLogNotFoundError (404 AUDIT_LOG_NOT_FOUND) quando o registro não existe (R6)', async () => {
      await expect(service.getById(crypto.randomUUID())).rejects.toThrow(AuditLogNotFoundError);
    });

    it('respeita a hora exata quando from e to incluem horário ISO', async () => {
      const first = await service.record(buildInput({ action: 'USER_SUSPENDED' }));
      first.createdAt = new Date('2026-11-07T15:00:00.000Z');

      const second = await service.record(buildInput({ action: 'GROUP_DELETED' }));
      second.createdAt = new Date('2026-11-07T20:00:00.000Z');

      const afterEighteen = await service.list({
        page: 1,
        pageSize: 10,
        from: '2026-11-07T18:00:00Z',
      });
      const beforeSixteen = await service.list({
        page: 1,
        pageSize: 10,
        to: '2026-11-07T16:00:00Z',
      });

      expect(afterEighteen.items.map((item) => item.id)).toEqual([second.id]);
      expect(beforeSixteen.items.map((item) => item.id)).toEqual([first.id]);
    });
  });

  describe('CCD102 — exportação, resumo, filtros rápidos e IP', () => {
    const adminId = crypto.randomUUID();

    it('CA1: exporta em CSV só os registros filtrados e registra a exportação no log', async () => {
      await service.record(buildInput({ action: 'USER_SUSPENDED', reason: 'Fraude no anúncio' }));
      await service.record(buildInput({ action: 'ALBUM_CREATED', reason: undefined }));

      const file = await service.export({ action: 'USER_SUSPENDED' }, adminId);
      const csv = file.content.toString('utf8');

      expect(file.total).toBe(1);
      expect(file.contentType).toContain('text/csv');
      expect(file.fileName).toMatch(/^log-de-auditoria-\d{4}-\d{2}-\d{2}\.csv$/);
      expect(csv).toContain('Data e hora;Responsável;Ação;Alvo;Justificativa\r\n');
      expect(csv).toContain('USER_SUSPENDED');
      expect(csv).toContain('Fraude no anúncio');
      expect(csv).not.toContain('ALBUM_CREATED');
      expect(repository.auditLogs.at(-1)).toMatchObject({
        adminId,
        action: 'AUDIT_LOGS_EXPORTED',
        details: { filters: { action: 'USER_SUSPENDED' }, total: 1 },
      });
    });

    it('CA2: recusa exportar quando os filtros não têm registros e não grava nada', async () => {
      await service.record(buildInput({ action: 'USER_SUSPENDED' }));

      await expect(service.export({ action: 'GROUP_DELETED' }, adminId)).rejects.toThrow(
        NoAuditLogsToExportError,
      );
      expect(repository.auditLogs).toHaveLength(1);
    });

    it('recusa exportar mais de 10.000 registros e pede para refinar os filtros', async () => {
      repository.count = () => Promise.resolve(EXPORT_LIMIT + 1);

      await expect(service.export({}, adminId)).rejects.toThrow(TooManyAuditLogsToExportError);
    });

    it('exporta quando o total é exatamente 10.000', async () => {
      await service.record(buildInput());
      repository.count = () => Promise.resolve(EXPORT_LIMIT);

      await expect(service.export({}, adminId)).resolves.toMatchObject({ total: 1 });
    });

    it('CA3: resume os últimos 30 dias com total, variação e média diária', async () => {
      const now = new Date('2026-12-01T12:00:00Z');
      for (const days of [1, 2, 3, 40, 45]) {
        const entry = await service.record(buildInput());
        entry.createdAt = new Date(now.getTime() - days * DAY_IN_MS);
      }

      const summary = await service.summary(now);

      expect(summary).toEqual({ total30d: 3, variation: 50, dailyAverage: 0.1 });
    });

    it('CA3: sem ações nos 30 dias anteriores, a variação é nula', async () => {
      const summary = await service.summary(new Date());

      expect(summary).toEqual({ total30d: 0, variation: null, dailyAverage: 0 });
    });

    it('CA4: o filtro rápido Banimentos traz só suspensões e bloqueios', async () => {
      const suspended = await service.record(buildInput({ action: 'USER_SUSPENDED' }));
      const blocked = await service.record(buildInput({ action: 'USER_BLOCKED' }));
      await service.record(buildInput({ action: 'GROUP_DELETED', reason: 'Grupo inativo' }));

      const result = await service.list({ page: 1, pageSize: 10, preset: 'BANS' });

      expect(result.items.map((item) => item.id).sort()).toEqual([suspended.id, blocked.id].sort());
    });

    it('CA4: Remoção de grupos e Mudança de papel trazem só as ações deles', async () => {
      const removed = await service.record(buildInput({ action: 'GROUP_DELETED' }));
      const role = await service.record(
        buildInput({ action: 'USER_ROLE_UPDATED', reason: undefined }),
      );

      const groups = await service.list({ page: 1, pageSize: 10, preset: 'GROUP_REMOVALS' });
      const roles = await service.list({ page: 1, pageSize: 10, preset: 'ROLE_CHANGES' });

      expect(groups.items.map((item) => item.id)).toEqual([removed.id]);
      expect(roles.items.map((item) => item.id)).toEqual([role.id]);
    });

    it('CA5: grava o IP do request e encontra a ação pela busca por IP', async () => {
      const known = await runWithIpAddress('203.0.113.7', () => service.record(buildInput()));
      await runWithIpAddress('198.51.100.2', () => service.record(buildInput()));

      const result = await service.list({ page: 1, pageSize: 10, ip: '203.0.113.7' });

      expect(known.ipAddress).toBe('203.0.113.7');
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ id: known.id, ipAddress: '203.0.113.7' });
    });

    it('fora de um request, grava a ação sem IP', async () => {
      const entry = await service.record(buildInput());

      expect(entry.ipAddress).toBeNull();
    });
  });
});
