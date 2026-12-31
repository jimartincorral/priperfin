import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { IsNumber, ValidateIf } from 'class-validator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { BankCheckService } from './bank-check.service';

export class CorrectStartDto {
  /** The difference on screen; nothing changes when it is another by now. */
  @IsNumber()
  difference: number;
}

export class IgnoreDifferenceDto {
  /** Null reports the difference again. */
  @ValidateIf((dto: IgnoreDifferenceDto) => dto.difference !== null)
  @IsNumber()
  difference: number | null;
}

const validate = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

/** Whether the linked accounts agree with their bank, and still sync. */
@Controller('bank-check')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
export class BankCheckController {
  constructor(private readonly checks: BankCheckService) {}

  @Get()
  getAll(@CurrentProfile() profile: Profile) {
    return this.checks.getAll(profile.id);
  }

  @Post(':accountId/start')
  @UsePipes(validate)
  correctStart(
    @Param('accountId') accountId: string,
    @Body() dto: CorrectStartDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.checks.correctStart(accountId, profile.id, dto.difference);
  }

  @Post(':accountId/ignore')
  @UsePipes(validate)
  ignore(
    @Param('accountId') accountId: string,
    @Body() dto: IgnoreDifferenceDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.checks.ignore(accountId, profile.id, dto.difference);
  }
}
