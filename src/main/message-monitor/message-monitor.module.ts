import { Module } from '@nestjs/common';
import { MessageMonitorService } from './message-monitor.service';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { BridgeModule } from '../bridge/bridge.module';

@Module({
  imports: [ToolkitModule, WindowBindModule, BridgeModule],
  providers: [MessageMonitorService],
  exports: [MessageMonitorService],
})
export class MessageMonitorModule {}
