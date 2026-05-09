import { Module } from '@nestjs/common';
import { BootstrapModule } from './bootstrap/bootstrap.module';
import { WindowBindModule } from './window-bind/window-bind.module';
import { BridgeModule } from './bridge/bridge.module';
import { LocalApiModule } from './local-api/local-api.module';
import { PackRuntimeModule } from './pack-runtime/pack-runtime.module';
import { ResolverModule } from './resolver/resolver.module';
import { StateModule } from './state/state.module';
import { NavigationModule } from './navigation/navigation.module';
import { ToolkitModule } from '../toolkit/toolkit.module';
import { SessionLogModule } from './session-log/session-log.module';
import { MessageMonitorModule } from './message-monitor/message-monitor.module';
import { CodePacksModule } from './code-packs/code-packs.module';

@Module({
  imports: [
    BootstrapModule,
    ToolkitModule,
    WindowBindModule,
    BridgeModule,
    LocalApiModule,
    PackRuntimeModule,
    ResolverModule,
    StateModule,
    NavigationModule,
    SessionLogModule,
    MessageMonitorModule,
    CodePacksModule,
  ],
})
export class MainModule {}
