import {
  Controller,
  Post,
  Get,
  Put,
  Param,
  Res,
  UseInterceptors,
  UploadedFile,
  Body,
  Logger,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AutoBackupService } from './auto-backup.service';
import { BackupService } from './backup.service';
import { Response } from 'express';
import { IsBoolean, IsNotEmpty, IsString } from 'class-validator';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { forLog } from '../log-error';

class AutomaticDto {
  @IsBoolean()
  enabled: boolean;
}

class RestoreAutomaticDto {
  @IsString()
  @IsNotEmpty()
  filename: string;
}

const checked = new ValidationPipe({ transform: true, whitelist: true });

@Controller('backup')
@UseGuards(SessionAuthGuard)
export class BackupController {
  private readonly logger = new Logger(BackupController.name);

  constructor(
    private readonly backupService: BackupService,
    private readonly automatic: AutoBackupService,
  ) {}

  @Post('create')
  @Throttle({ default: { limit: 25, ttl: 3600000 } })
  async createBackup(
    @Body('encryptionKey') encryptionKey: string | undefined,
    @Res() res: Response,
    @CurrentProfile() profile: Profile,
  ) {
    const { filename, filePath } = await this.backupService.createBackup(
      profile.id,
      encryptionKey,
    );
    this.logger.log(`Backup created: ${filename} at ${filePath}`);
    // For direct download after creation, or just return metadata
    res.status(201).json({
      message: 'Backup created successfully',
      filename: filename,
      downloadUrl: `/api/backup/download/${filename}`,
    });
  }

  @Get('list')
  async listBackups(@CurrentProfile() profile: Profile) {
    return this.backupService.listBackups(profile.id);
  }

  /** The backups made by themselves, one a day. */
  @Get('automatic')
  getAutomatic(@CurrentProfile() profile: Profile) {
    return this.automatic.get(profile.id);
  }

  @Put('automatic')
  @UsePipes(checked)
  setAutomatic(@Body() dto: AutomaticDto, @CurrentProfile() profile: Profile) {
    return this.automatic.setEnabled(profile.id, dto.enabled);
  }

  @Post('automatic/restore')
  @UsePipes(checked)
  @Throttle({ default: { limit: 25, ttl: 3600000 } })
  async restoreAutomatic(
    @Body() dto: RestoreAutomaticDto,
    @CurrentProfile() profile: Profile,
  ) {
    await this.automatic.restore(profile.id, dto.filename);
    return { restored: true };
  }

  @Get('download/:filename')
  async downloadBackup(
    @Param('filename') filename: string,
    @Res() res: Response,
    @CurrentProfile() profile: Profile,
  ) {
    this.logger.log(`Download requested for: ${filename}`);
    try {
      const [fileStream, mimeType] =
        await this.backupService.getBackupFileStream(filename, profile.id);

      this.logger.log('File stream obtained, sending response');
      res.set({
        'Content-Type': mimeType,
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      fileStream.pipe(res);
    } catch (error) {
      this.logger.error(`Download failed: ${forLog(error)}`);
      throw error;
    }
  }

  @Post('restore')
  @Throttle({ default: { limit: 25, ttl: 3600000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: async (req, file, cb) => {
          // The OS temp dir, not process.cwd(): in the desktop app the cwd is
          // the server tree inside the application bundle, which must stay
          // read-only (and, on macOS, matches its code signature).
          const uploadPath = path.join(os.tmpdir(), 'priperfin-uploads');
          await fs.mkdir(uploadPath, { recursive: true });
          cb(null, uploadPath);
        },
        filename: (req, file, cb) => {
          cb(null, `${Date.now()}_${file.originalname}`);
        },
      }),
    }),
  )
  async restoreBackup(
    @UploadedFile() file: Express.Multer.File,
    @Body('confirmOverwrite') confirmOverwrite: string, // Expecting 'true' or 'false'
    @Body('decryptionKey') decryptionKey: string | undefined,
    @Res() res: Response,
    @CurrentProfile() profile: Profile,
  ) {
    if (!file) {
      res.status(400).json({ message: 'No backup file uploaded.' });
      return;
    }

    const overwrite = confirmOverwrite === 'true';
    try {
      await this.backupService.restoreBackup(
        file.path,
        overwrite,
        profile.id,
        decryptionKey,
      );
      res.status(200).json({
        message: 'Backup restored successfully.',
        requiresReload: true,
        hint: 'Please refresh the page to see restored data.',
      });
    } finally {
      // Clean up the uploaded file
      await fs
        .unlink(file.path)
        .catch((err) =>
          this.logger.error(`Failed to delete uploaded file: ${err.message}`),
        );
    }
  }
}
