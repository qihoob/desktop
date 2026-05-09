import { Module } from '@nestjs/common';
import { PaddleResidentService } from './ocr/paddle-resident.service';
import { DoubleOcrService } from './ocr/double-ocr.service';
import { VisualEngineService } from './visual-engine/visual-engine.service';

import { MouseService } from './mouse/mouse.service';
import { KeyboardService } from './keyboard/keyboard.service';
import { CoordinateMapService } from './coordinate-map/coordinate-map.service';
import { UiaInspectorService } from './ui-automation/uia-inspector.service';
import { WebContentsAdapterService } from './web-contents-adapter/web-contents-adapter.service';
import { ClipboardService } from './clipboard/clipboard.service';
import { FileReaderService } from './file-reader/file-reader.service';
import { MediaUploaderService } from './media-uploader/media-uploader.service';
import { AsrService } from './asr/asr.service';
import { ToolkitRegistryService } from './toolkit-registry';

const services = [
  PaddleResidentService, DoubleOcrService,
  VisualEngineService,
  MouseService, KeyboardService,
  CoordinateMapService, UiaInspectorService, WebContentsAdapterService,
  ClipboardService, FileReaderService, MediaUploaderService,
  AsrService, ToolkitRegistryService,
];

@Module({ providers: services, exports: services })
export class ToolkitModule {}
