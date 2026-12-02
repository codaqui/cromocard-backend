import type { Request, Response } from 'express';

import { MissingFileError } from '@/domains/uploads/uploads.module';
import { getAuthenticatedUser } from '@/shared/middlewares/authenticate';
import { ok } from '@/shared/utils/http-response';

import type { ProfileService } from './profile.service';
import { updateMeSchema } from './profile.validator';

function uploadedContent(req: Request): Buffer {
  if (!req.file) throw new MissingFileError();
  return req.file.buffer;
}

export class ProfileController {
  constructor(private readonly service: ProfileService) {}

  getMe = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.getMe(getAuthenticatedUser(req).id));
  };

  updateMe = async (req: Request, res: Response): Promise<void> => {
    const input = updateMeSchema.parse(req.body);
    ok(res, await this.service.updateMe(getAuthenticatedUser(req).id, input));
  };

  uploadAvatar = async (req: Request, res: Response): Promise<void> => {
    const content = uploadedContent(req);
    ok(res, await this.service.uploadAvatar(getAuthenticatedUser(req).id, content));
  };

  removeAvatar = async (req: Request, res: Response): Promise<void> => {
    ok(res, await this.service.removeAvatar(getAuthenticatedUser(req).id));
  };
}
