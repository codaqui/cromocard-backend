import type { Request, Response } from 'express';

import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { created } from '@/shared/utils/http-response';

import type { ProfileReportsService } from './profile-reports.service';
import { profileReportParamsSchema, profileReportSchema } from './profile-reports.validator';

export class ProfileReportsController {
  constructor(private readonly service: ProfileReportsService) {}

  report = async (req: Request, res: Response): Promise<void> => {
    const { userId } = profileReportParamsSchema.parse(req.params);
    const input = profileReportSchema.parse(req.body);
    created(res, await this.service.report(getAuthenticatedUser(req).id, userId, input));
  };
}
