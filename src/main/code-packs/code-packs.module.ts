import { Module } from '@nestjs/common';
import { ToolkitModule } from '../../toolkit/toolkit.module';
import { WindowBindModule } from '../window-bind/window-bind.module';
import { PackRuntimeModule } from '../pack-runtime/pack-runtime.module';
import { CopyWechatContactsService } from './copy-wechat-contacts.service';
import { CopyWechatChatHistoryService } from './copy-wechat-chat-history.service';

@Module({
  imports: [ToolkitModule, WindowBindModule, PackRuntimeModule],
  providers: [CopyWechatContactsService, CopyWechatChatHistoryService],
  exports: [CopyWechatContactsService, CopyWechatChatHistoryService],
})
export class CodePacksModule {}
