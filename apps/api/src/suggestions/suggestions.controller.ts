import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { SuggestionsService } from './suggestions.service';
import {
  AcceptSuggestionsDto,
  DismissSuggestionDto,
  SimilarDto,
  SuggestCategoryDto,
  UndoCategoriesDto,
} from './suggestions.dto';

/**
 * Categories, rules and budgets PriPerFin suggests. Nothing changes until one
 * is accepted.
 */
@Controller('suggestions')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  @Get()
  getAll(@CurrentProfile() profile: Profile) {
    return this.suggestions.getAll(profile.id);
  }

  /** The category of a transaction being typed in. */
  @Get('category')
  forDescription(
    @Query() query: SuggestCategoryDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.suggestions.forDescription(query, profile.id);
  }

  /** Same payee, still without a category, once this one has been given one. */
  @Get('similar')
  similar(@Query() query: SimilarDto, @CurrentProfile() profile: Profile) {
    return this.suggestions.similar(query.transactionId, profile.id);
  }

  @Post('similar')
  applyToSimilar(@Body() dto: SimilarDto, @CurrentProfile() profile: Profile) {
    return this.suggestions.applyToSimilar(dto.transactionId, profile.id);
  }

  @Post('accept')
  accept(
    @Body() dto: AcceptSuggestionsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.suggestions.accept(dto.items, profile.id);
  }

  @Post('dismiss')
  dismiss(
    @Body() dto: DismissSuggestionDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.suggestions.dismiss(dto.key, profile.id, dto.undo);
  }

  /** Takes back the categories an `accept` has just set. */
  @Post('undo-categories')
  undo(@Body() dto: UndoCategoriesDto, @CurrentProfile() profile: Profile) {
    return this.suggestions.undoCategories(dto.categorised, profile.id);
  }
}
