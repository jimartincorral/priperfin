import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RulesService } from './rules.service';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { DivisionsService } from './divisions.service';
import { DivideDto } from './dto/divide.dto';
import { CreateRuleDto } from './dto/create-rule.dto';
import { ReorderRulesDto } from './dto/reorder-rules.dto';
import { UpdateRuleDto } from './dto/update-rule.dto';
import { TestRuleDto } from './dto/test-rule.dto';
import { Profile } from '../generated/client';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';

@Controller('rules')
@UseGuards(SessionAuthGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class RulesController {
  constructor(
    private readonly rulesService: RulesService,
    private readonly divisions: DivisionsService,
  ) {}

  @Post()
  create(
    @Body() createRuleDto: CreateRuleDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.rulesService.create(createRuleDto, profile.id);
  }

  @Get()
  findAll(
    @Query('enabled') enabled: string | undefined,
    @CurrentProfile() profile: Profile,
  ) {
    const isEnabled =
      enabled === 'true' ? true : enabled === 'false' ? false : undefined;
    return this.rulesService.findAll(profile.id, isEnabled);
  }

  @Post('test')
  testRule(
    @Body() testRuleDto: TestRuleDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.rulesService.testRule(
      testRuleDto.conditionsJson,
      profile.id,
      testRuleDto.limit,
    );
  }

  @Post('reorder')
  reorderPriorities(
    @Body() body: ReorderRulesDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.rulesService.reorder(body.ruleIds, profile.id);
  }

  /** What a rule says about dividing this payment, or words for a new one. */
  @Get('division')
  division(
    @Query('transactionId') transactionId: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.divisions.forPayment(transactionId ?? '', profile.id);
  }

  /** Makes payments a rule divided whole again. */
  @Post('undivide')
  undivide(@Body() dto: DivideDto, @CurrentProfile() profile: Profile) {
    return this.divisions.undo(dto.transactionIds, profile.id);
  }

  /** The whole payments a rule that divides would fit. */
  @Get(':id/payments')
  @UseInterceptors(PayeeTitlesInterceptor)
  payments(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.divisions.payments(id, profile.id);
  }

  @Post(':id/divide')
  divide(
    @Param('id') id: string,
    @Body() dto: DivideDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.divisions.divide(id, dto.transactionIds, profile.id);
  }

  @Post(':id/apply')
  applyToExisting(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.rulesService.applyToExisting(id, profile.id);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.rulesService.findOne(id, profile.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateRuleDto: UpdateRuleDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.rulesService.update(id, profile.id, updateRuleDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.rulesService.remove(id, profile.id);
  }
}
