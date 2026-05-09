import { Module } from '@nestjs/common';
import { AnchorStudioService } from './anchor-studio.service';
import { RecorderWorkerService } from './recorder-worker.service';
import { VisualEngineService } from '../../toolkit/visual-engine/visual-engine.service';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { StateModule } from '../state/state.module';
import { ResolverModule } from '../resolver/resolver.module';
import { PackRuntimeModule } from '../pack-runtime/pack-runtime.module';
import { BridgeModule } from '../bridge/bridge.module';

@Module({
  imports: [ToolkitModule, WindowBindModule, StateModule, ResolverModule, PackRuntimeModule, BridgeModule],
  providers: [AnchorStudioService, RecorderWorkerService],
  exports: [AnchorStudioService, RecorderWorkerService],
})
export class LocalApiModule {}
