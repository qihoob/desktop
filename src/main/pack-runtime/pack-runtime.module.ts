import { Module } from '@nestjs/common';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { StateModule } from '../state/state.module';
import { NavigationModule } from '../navigation/navigation.module';
import { ResolverModule } from '../resolver/resolver.module';
import { SessionLogModule } from '../session-log/session-log.module';
import { StepExecutorService } from './step-executor.service';
import { PackRunnerService } from './pack-runner.service';
import { WechatEventMonitorService } from './wechat-event-monitor.service';
import { CheckpointService } from './checkpoint.service';

@Module({
  imports: [ToolkitModule, WindowBindModule, StateModule, NavigationModule, ResolverModule, SessionLogModule],
  providers: [CheckpointService, StepExecutorService, PackRunnerService, WechatEventMonitorService],
  exports: [PackRunnerService, WechatEventMonitorService, CheckpointService],
})
export class PackRuntimeModule {}
