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
} from '@nestjs/common';
import { RulesService } from './rules.service';
import { CreateRuleDto } from './dto/create-rule.dto';
import { UpdateRuleDto } from './dto/update-rule.dto';
import { TestRuleDto } from './dto/test-rule.dto';
import { Profile } from '../generated/client';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';

@Controller('rules')
@UseGuards(SessionAuthGuard)
export class RulesController {
  constructor(private readonly rulesService: RulesService) {}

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
    @Body() body: { ruleIds: string[] },
    @CurrentProfile() profile: Profile,
  ) {
    return this.rulesService.reorder(body.ruleIds, profile.id);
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
