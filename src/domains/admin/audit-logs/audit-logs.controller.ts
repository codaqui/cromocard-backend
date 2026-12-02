import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { download, ok, paginated } from '@/shared/utils/http-response';

import type { AuditLogService } from './audit-logs.service';
import {
  auditLogFiltersSchema,
  auditLogIdParamSchema,
  listAuditLogsQuerySchema,
} from './audit-logs.validator';

export class AuditLogsController {
  constructor(private readonly auditLogService: AuditLogService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const filters = listAuditLogsQuerySchema.parse(req.query);
    const { items, meta } = await this.auditLogService.list(filters);
    paginated(res, items, meta);
  };

  summary = async (_req: Request, res: Response): Promise<void> => {
    ok(res, await this.auditLogService.summary());
  };

  export = async (req: Request, res: Response): Promise<void> => {
    const filters = auditLogFiltersSchema.parse(req.query);
    const { id: adminId } = getAuthenticatedUser(req);
    const { total, ...file } = await this.auditLogService.export(filters, adminId);
    res.setHeader('X-Total-Count', String(total));
    download(res, file);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = auditLogIdParamSchema.parse(req.params);
    ok(res, await this.auditLogService.getById(id));
  };
}
