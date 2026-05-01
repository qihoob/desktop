import { Module } from '@nestjs/common';
import { NavigationRunnerService } from './navigation-runner.service';

@Module({
  providers: [NavigationRunnerService],
  exports: [NavigationRunnerService],
})
export class NavigationModule {}
