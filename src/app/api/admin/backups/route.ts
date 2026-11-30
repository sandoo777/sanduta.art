/**
 * API: List Backups
 * GET /api/admin/backups
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { promises as fs } from 'fs';
import {
  BackupCategory,
  BackupEngine,
  BackupStatus,
  BackupType,
  type BackupMetadata,
} from '@/modules/backup/useBackupEngine';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function GET(_req: NextRequest) {
  try {
    // Only ADMIN can access backups
    const { user, error } = await requireRole(['ADMIN']);
    if (error) return error;

    logger.info('API:Backups', 'Listing backups', { userId: user.id });

    // Get all backups
    const backups = await BackupEngine.listBackups();

    return NextResponse.json({
      success: true,
      backups,
      count: backups.length,
    });
  } catch (err) {
    logApiError('API:Backups', err);
    return createErrorResponse('Failed to list backups', 500);
  }
}

/**
 * API: Create Manual Backup
 * POST /api/admin/backups
 */
export async function POST(req: NextRequest) {
  try {
    // Only ADMIN can create backups
    const { user, error } = await requireRole(['ADMIN']);
    if (error) return error;

    const body = await req.json();
    const category = (body?.category ?? 'FULL') as BackupCategory;

    logger.info('API:Backups', 'Creating manual backup', { userId: user.id, category });

    let backup: BackupMetadata;
    switch (category) {
      case BackupCategory.DATABASE:
      case BackupCategory.FILES:
      case BackupCategory.CONFIG:
      case BackupCategory.LOGS: {
        const backupId = `manual_${Date.now()}`;
        const backupPath = `${BackupEngine.getBasePath()}/manual/${backupId}`;
        await fs.mkdir(backupPath, { recursive: true });

        const partial = category === BackupCategory.DATABASE
          ? await BackupEngine.backupDatabase(backupPath)
          : category === BackupCategory.FILES
            ? await BackupEngine.backupFiles(backupPath)
            : await BackupEngine.backupConfig(backupPath);

        backup = {
          id: backupId,
          type: BackupType.MANUAL,
          category,
          status: BackupStatus.COMPLETED,
          size: partial.size,
          path: backupPath,
          encrypted: true,
          compressed: true,
          checksum: await BackupEngine.calculateChecksum(backupPath),
          createdAt: new Date(),
          completedAt: new Date(),
        };
        await BackupEngine.saveMetadata(backup);
        break;
      }
      case BackupCategory.FULL:
      default:
        backup = await BackupEngine.createFullBackup();
        break;
    }

    if (backup.status === BackupStatus.COMPLETED) {
      return NextResponse.json({
        success: true,
        backup,
        message: 'Backup created successfully',
      });
    } else {
      return createErrorResponse(backup.error || 'Backup failed', 500);
    }
  } catch (err) {
    logApiError('API:Backups', err);
    return createErrorResponse('Failed to create backup', 500);
  }
}
