import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { PhoneAccessService } from './phone-access.service';
import { PhoneDevicesService } from './phone-devices.service';
import { getPhone } from './phone-request';
import { NotFromPhone } from './phone.guard';

/** "Use on your phone" in Settings. Every answer is how things stand after it. */
@Controller('phone-access')
@UseGuards(SessionAuthGuard)
export class PhoneAccessController {
  constructor(
    private readonly access: PhoneAccessService,
    private readonly devices: PhoneDevicesService,
  ) {}

  /** A phone learns only that it is one, so that Settings can leave this out. */
  @Get()
  getStatus(@Req() req: Request, @CurrentProfile() profile: Profile) {
    if (getPhone(req)) return { available: false, fromPhone: true };
    return this.access.getStatus(profile.id);
  }

  @Post('start')
  @NotFromPhone()
  async start(@CurrentProfile() profile: Profile) {
    await this.access.start();
    return this.access.getStatus(profile.id);
  }

  @Post('stop')
  @NotFromPhone()
  async stop(@CurrentProfile() profile: Profile) {
    await this.access.stop();
    return this.access.getStatus(profile.id);
  }

  /** What the QR code holds, and the code to type instead. */
  @Post('codes')
  @NotFromPhone()
  createCode(@CurrentProfile() profile: Profile) {
    return this.access.createCode(profile.id);
  }

  @Delete('phones/:id')
  @NotFromPhone()
  async remove(@CurrentProfile() profile: Profile, @Param('id') id: string) {
    await this.devices.remove(profile.id, id);
    return this.access.getStatus(profile.id);
  }
}
