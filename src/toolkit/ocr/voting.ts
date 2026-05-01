import type { OcrBox, OcrResult } from './types';

const IOU_THRESHOLD = 0.5;
const MIN_CONFIDENCE = 0.4;

function iou(a: OcrBox['box'], b: OcrBox['box']): number {
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  const ix = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
  const iy = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
  const inter = ix * iy;
  if (inter === 0) return 0;
  return inter / (aw * ah + bw * bh - inter);
}

export function vote(paddle: OcrResult, rapid: OcrResult): OcrResult {
  const agreed: OcrBox[] = [];
  const usedRapid = new Set<number>();

  for (const pb of paddle.boxes) {
    if (pb.confidence < MIN_CONFIDENCE) continue;
    const match = rapid.boxes.findIndex(
      (rb, i) => !usedRapid.has(i) && iou(pb.box, rb.box) >= IOU_THRESHOLD,
    );
    if (match !== -1) {
      const rb = rapid.boxes[match];
      usedRapid.add(match);
      const text = pb.confidence >= rb.confidence ? pb.text : rb.text;
      agreed.push({ text, confidence: (pb.confidence + rb.confidence) / 2, box: pb.box });
    } else if (pb.confidence >= 0.7) {
      agreed.push(pb);
    }
  }

  for (let i = 0; i < rapid.boxes.length; i++) {
    if (!usedRapid.has(i) && rapid.boxes[i].confidence >= 0.7) {
      agreed.push(rapid.boxes[i]);
    }
  }

  return { boxes: agreed, engine: 'voted' };
}
