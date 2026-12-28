import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { PhoneAccessController } from './phone-access.controller';
import { PhoneAccessService } from './phone-access.service';
import { PhoneDevicesService } from './phone-devices.service';
import { PhoneGuard } from './phone.guard';

@Module({
  imports: [PrismaModule],
  controllers: [PhoneAccessController],
  providers: [
    PhoneAccessService,
    PhoneDevicesService,
    // Over every route of the app, not just this module's.
    { provide: APP_GUARD, useClass: PhoneGuard },
  ],
})
export class PhoneAccessModule {}
