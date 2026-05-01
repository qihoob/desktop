export interface OcrBox {
  text: string;
  confidence: number;
  box: [number, number, number, number]; // x, y, w, h
}

export interface OcrResult {
  boxes: OcrBox[];
  engine: 'paddle' | 'rapid' | 'voted';
}

export interface OcrRequest {
  image_b64: string; // base64 PNG
  region?: [number, number, number, number]; // optional crop: x, y, w, h
}
