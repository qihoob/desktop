import { Module } from '@nestjs/common';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { StateDetectorService } from './state-detector.service';

@Module({
  imports: [ToolkitModule, WindowBindModule],
  providers: [StateDetectorService],
  exports: [StateDetectorService],
})
export class StateModule {}
