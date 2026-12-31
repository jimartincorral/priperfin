import {
  Controller,
  Get,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { AllowApiToken } from '../auth/decorators/allow-api-token.decorator';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { HaSummaryService } from './ha-summary.service';
import { RecurringService } from '../recurring/recurring.service';

/**
 * Endpoints for the Home Assistant integration. /summary and /bills are the
 * only routes in the API that accept a long-lived API token; everything else
 * needs a PIN session.
 */
@Controller('ha')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
export class HaController {
  constructor(
    private readonly summary: HaSummaryService,
    private readonly recurring: RecurringService,
  ) {}

  @Get('summary')
  @AllowApiToken()
  getSummary(@CurrentProfile() profile: Profile) {
    return this.summary.getSummary(profile);
  }

  /** Bills made and to come, for the calendar: `?from=` and `?to=` (YYYY-MM-DD). */
  @Get('bills')
  @AllowApiToken()
  getBills(
    @Query('from') from: string,
    @Query('to') to: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.recurring.getCalendar(profile.id, from, to);
  }

  /** What the Settings page shows to help set the integration up. */
  @Get('info')
  getInfo() {
    const hostname = process.env.PRIPERFIN_ADDON_HOSTNAME || null;
    const port = process.env.PORT || '3000';
    return {
      addonHostname: hostname,
      integrationUrl: hostname ? `http://${hostname}:${port}` : null,
      appVersion: process.env.PRIPERFIN_VERSION || null,
      allowDirectAccess: process.env.PRIPERFIN_ALLOW_DIRECT_ACCESS === 'true',
    };
  }
}
