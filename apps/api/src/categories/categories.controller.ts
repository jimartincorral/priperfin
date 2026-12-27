import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UsePipes,
  ValidationPipe,
  UseGuards,
} from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { MONTH_PATTERN } from '../budgets/budget-engine';
import { CreateCategoryDto } from './create-category.dto';
import { UpdateCategoryDto } from './update-category.dto';
import { CategoryType, Profile } from '../generated/client';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';

@Controller('categories')
@UseGuards(SessionAuthGuard)
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Post()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  create(
    @Body() createCategoryDto: CreateCategoryDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.categoriesService.create(createCategoryDto, profile.id);
  }

  @Get()
  findAll(
    @CurrentProfile() profile: Profile,
    @Query('type') type?: CategoryType,
    /** The month to give each budget for (YYYY-MM); this month by default. */
    @Query('month') month?: string,
  ) {
    if (month !== undefined && !MONTH_PATTERN.test(month)) {
      throw new BadRequestException('month must be YYYY-MM');
    }
    return this.categoriesService.findAll(profile.id, type, month);
  }

  @Patch(':id')
  // Fields the DTO does not list are dropped, so a request cannot reach the
  // stored budget history or move the category to another profile.
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  update(
    @Param('id') id: string,
    @Body() updateCategoryDto: UpdateCategoryDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.categoriesService.update(id, profile.id, updateCategoryDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.categoriesService.remove(id, profile.id);
  }
}
