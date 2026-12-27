import { Controller, Get, Post, Body, Param, UseGuards } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';

@Controller('settings')
@UseGuards(SessionAuthGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  findAll(@CurrentProfile() profile: Profile) {
    return this.settingsService.findAll(profile.id);
  }

  @Get(':key')
  findOne(@Param('key') key: string, @CurrentProfile() profile: Profile) {
    return this.settingsService.findOne(key, profile.id);
  }

  @Post(':key') // Using POST/PATCH for update
  update(
    @Param('key') key: string,
    @Body() body: { value: string },
    @CurrentProfile() profile: Profile,
  ) {
    return this.settingsService.update(key, body.value, profile.id);
  }
}
