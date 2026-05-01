import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { readdirSync } from 'fs';
import { join } from 'path';
import { MainModule } from '../main.module';
import { GROUPS_DIR } from '../config/paths';
import { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';

let nestApp: INestApplicationContext | null = null;

export async function bootstrap(): Promise<INestApplicationContext> {
  nestApp = await NestFactory.createApplicationContext(MainModule, {
    logger: ['error', 'warn', 'log'],
  });
  loadAllCoordMaps(nestApp.get(CoordinateMapService));
  return nestApp;
}

function loadAllCoordMaps(coordMap: CoordinateMapService): void {
  let entries;
  try { entries = readdirSync(GROUPS_DIR, { withFileTypes: true }); } catch { return; }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const yamlPath = join(GROUPS_DIR, entry.name, 'coord-map.yml');
    try {
      coordMap.load(entry.name, yamlPath);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[bootstrap] coord-map load failed for "${entry.name}":`, String(err));
    }
  }
}

export async function teardown(): Promise<void> {
  if (nestApp) {
    await nestApp.close();
    nestApp = null;
  }
}

export function getNestApp(): INestApplicationContext {
  if (!nestApp) throw new Error('NestJS app not yet bootstrapped');
  return nestApp;
}
