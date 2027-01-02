import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import type { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { PayeeFiguresService } from './payee-figures.service';
import {
  PayeeDetailsDto,
  PayeeSpendingDto,
  PreviewPayeeDto,
  ProposePayeeDto,
  SavePayeeDto,
} from './payees.dto';
import { PayeesService } from './payees.service';

/** Names for shops, companies and people. */
@Controller('payees')
@UseGuards(SessionAuthGuard)
// It also makes the year a number: as text, the year after 2026 is 20261
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
@UseInterceptors(UntilChangedInterceptor)
export class PayeesController {
  constructor(
    private readonly payees: PayeesService,
    private readonly figures: PayeeFiguresService,
  ) {}

  @Get()
  findAll(@CurrentProfile() profile: Profile) {
    return this.payees.findAll(profile.id);
  }

  @Get('spending')
  spending(
    @Query() query: PayeeSpendingDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.figures.spending(query, profile.id);
  }

  @Get('details')
  details(@Query() query: PayeeDetailsDto, @CurrentProfile() profile: Profile) {
    return this.figures.details(query, profile.id);
  }

  @Get('proposal')
  propose(
    @Query() { transactionId }: ProposePayeeDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.payees.propose(transactionId, profile.id);
  }

  /** Changes nothing: a list of words is too long for an address. */
  @Post('preview')
  preview(@Body() dto: PreviewPayeeDto, @CurrentProfile() profile: Profile) {
    return this.payees.preview(dto, profile.id);
  }

  @Post()
  create(@Body() dto: SavePayeeDto, @CurrentProfile() profile: Profile) {
    return this.payees.create(dto, profile.id);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() dto: SavePayeeDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.payees.update(id, dto, profile.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.payees.remove(id, profile.id);
  }
}
