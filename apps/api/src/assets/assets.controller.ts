import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { AssetsService } from './assets.service';
import { AssetDto, CreateAssetDto, SetAssetValueDto } from './assets.dto';

/** A home, a car and other valuables, whose worth the user types in. */
@Controller('assets')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Get()
  findAll(@CurrentProfile() profile: Profile) {
    return this.assets.findAll(profile.id);
  }

  @Post()
  create(@Body() dto: CreateAssetDto, @CurrentProfile() profile: Profile) {
    return this.assets.create(dto, profile.id);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() dto: AssetDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.assets.update(id, dto, profile.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.assets.remove(id, profile.id);
  }

  @Put(':id/values')
  setValue(
    @Param('id') id: string,
    @Body() dto: SetAssetValueDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.assets.setValue(id, dto, profile.id);
  }

  @Delete(':id/values/:day')
  removeValue(
    @Param('id') id: string,
    @Param('day') day: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.assets.removeValue(id, day, profile.id);
  }
}
