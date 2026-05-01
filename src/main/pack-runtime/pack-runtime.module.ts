import { Module } from '@nestjs/common';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { StateModule } from '../state/state.module';
import { ResolverModule } from '../resolver/resolver.module';
import { SessionLogModule } from '../session-log/session-log.module';
import { StepExecutorService } from './step-executor.service';
import { PackRunnerService } from './pack-runner.service';

@Module({
  imports: [ToolkitModule, WindowBindModule, StateModule, ResolverModule, SessionLogModule],
  providers: [StepExecutorService, PackRunnerService],
  exports: [PackRunnerService],
})
export class PackRuntimeModule {}
