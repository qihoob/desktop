import { Module } from '@nestjs/common';
import { PackResolverService } from './pack-resolver.service';

@Module({
  providers: [PackResolverService],
  exports: [PackResolverService],
})
export class ResolverModule {}
