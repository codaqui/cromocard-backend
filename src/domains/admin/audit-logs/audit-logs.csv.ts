import { csvExporter } from '@/domains/admin/reports/exporters/csv.exporter';
import type { FileDownload } from '@/shared/utils/http-response';
import { BRASILIA_TIME_ZONE } from '@/shared/utils/time-zone';

import type { AuditLogListItem } from './audit-logs.service';

const HEADERS = ['Data e hora', 'Responsável', 'Ação', 'Alvo', 'Justificativa', 'IP'];

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: BRASILIA_TIME_ZONE,
});

function toRow(item: AuditLogListItem): string[] {
  const target = item.entityId ? `${item.entityType} ${item.entityId}` : item.entityType;
  return [
    dateTimeFormat.format(item.createdAt),
    item.admin.name,
    item.action,
    target,
    item.reason ?? '',
    item.ipAddress ?? '',
  ];
}

export async function renderAuditLogsCsv(
  items: AuditLogListItem[],
  generatedAt: Date,
): Promise<FileDownload> {
  const content = await csvExporter.render({
    title: 'Log de auditoria',
    periodLabel: '',
    generatedAt: generatedAt.toISOString(),
    headers: HEADERS,
    rows: items.map(toRow),
  });
  const stamp = generatedAt.toISOString().slice(0, 10);
  return {
    fileName: `log-de-auditoria-${stamp}.${csvExporter.extension}`,
    contentType: csvExporter.contentType,
    content,
  };
}
