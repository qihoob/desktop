import { Module } from '@nestjs/common';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindService } from './window-bind.service';
import { LockService } from './lock.service';
import { WindowFinderService } from '../../toolkit/window-finder/window-finder.service';
import { WindowTrackerService } from '../../toolkit/window-tracker/window-tracker.service';
import { WindowSyncService } from '../../toolkit/window-sync/window-sync.service';

@Module({
  imports: [ToolkitModule],
  providers: [WindowBindService, LockService, WindowFinderService, WindowTrackerService, WindowSyncService],
  exports: [WindowBindService, LockService],
})
export class WindowBindModule {}
