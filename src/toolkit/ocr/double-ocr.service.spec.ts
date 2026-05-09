import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DoubleOcrService } from './double-ocr.service';
import { PaddleResidentService } from './paddle-resident.service';
import { VisualEngineService } from '../visual-engine/visual-engine.service';
import { vote } from './voting';

vi.mock('./paddle-resident.service');
vi.mock('../visual-engine/visual-engine.service');
vi.mock('./voting');

describe('DoubleOcrService', () => {
  let service: DoubleOcrService;
  let mockPaddle: { recognize: ReturnType<typeof vi.fn> };
  let mockVisualEngine: { ocrOnImage: ReturnType<typeof vi.fn> };

  const mockRequest = { image_b64: 'test_image' };
  const mockResult = { boxes: [{ text: 'hello', x: 10, y: 20, w: 50, h: 20, confidence: 0.9 }] };

  beforeEach(() => {
    mockPaddle = {
      recognize: vi.fn(),
    };
    mockVisualEngine = {
      ocrOnImage: vi.fn(),
    };

    service = new DoubleOcrService(
      mockPaddle as PaddleResidentService,
      mockVisualEngine as unknown as VisualEngineService,
    );
    vi.clearAllMocks();
  });

  describe('recognize', () => {
    it('votes when both engines succeed', async () => {
      mockPaddle.recognize.mockResolvedValue({ boxes: [{ text: 'paddle', confidence: 0.85 }] });
      mockVisualEngine.ocrOnImage.mockResolvedValue({ boxes: [{ text: 'rapid', confidence: 0.95 }] });
      vi.mocked(vote).mockReturnValue(mockResult);

      const result = await service.recognize(mockRequest);

      expect(vote).toHaveBeenCalledWith(
        { boxes: [{ text: 'paddle', confidence: 0.85 }] },
        { boxes: [{ text: 'rapid', confidence: 0.95 }] },
      );
      expect(result).toEqual(mockResult);
    });

    it('returns paddle result when visual engine fails', async () => {
      const paddleResult = { boxes: [{ text: 'paddle' }] };
      mockPaddle.recognize.mockResolvedValue(paddleResult);
      mockVisualEngine.ocrOnImage.mockRejectedValue(new Error('Visual engine failed'));

      const result = await service.recognize(mockRequest);

      expect(result).toEqual(paddleResult);
      expect(vote).not.toHaveBeenCalled();
    });

    it('returns visual engine result when paddle fails', async () => {
      const rapidResult = { boxes: [{ text: 'rapid' }] };
      mockPaddle.recognize.mockRejectedValue(new Error('Paddle failed'));
      mockVisualEngine.ocrOnImage.mockResolvedValue(rapidResult);

      const result = await service.recognize(mockRequest);

      expect(result).toEqual(rapidResult);
      expect(vote).not.toHaveBeenCalled();
    });

    it('throws when both engines fail', async () => {
      mockPaddle.recognize.mockRejectedValue(new Error('Paddle failed'));
      mockVisualEngine.ocrOnImage.mockRejectedValue(new Error('Visual engine failed'));

      await expect(service.recognize(mockRequest)).rejects.toThrow('Both OCR engines failed');
    });

    it('runs both engines in parallel', async () => {
      mockPaddle.recognize.mockResolvedValue({ boxes: [] });
      mockVisualEngine.ocrOnImage.mockResolvedValue({ boxes: [] });
      vi.mocked(vote).mockReturnValue({ boxes: [] });

      await service.recognize(mockRequest);

      expect(mockPaddle.recognize).toHaveBeenCalledWith(mockRequest);
      expect(mockVisualEngine.ocrOnImage).toHaveBeenCalledWith(mockRequest.image_b64);
    });

    it('passes request to paddle and image_b64 to visual engine', async () => {
      mockPaddle.recognize.mockResolvedValue({ boxes: [] });
      mockVisualEngine.ocrOnImage.mockResolvedValue({ boxes: [] });
      vi.mocked(vote).mockReturnValue({ boxes: [] });

      await service.recognize(mockRequest);

      expect(mockPaddle.recognize).toHaveBeenCalledWith(mockRequest);
      expect(mockVisualEngine.ocrOnImage).toHaveBeenCalledWith(mockRequest.image_b64);
    });

    it('handles large OCR results', async () => {
      const largeBoxes = Array(1000).fill(null).map((_, i) => ({
        text: `box${String(i)}`,
        confidence: 0.8,
      }));
      const largeResult = { boxes: largeBoxes };

      mockPaddle.recognize.mockResolvedValue(largeResult);
      mockVisualEngine.ocrOnImage.mockRejectedValue(new Error('Failed'));

      const result = await service.recognize(mockRequest);

      expect(result.boxes).toHaveLength(1000);
    });
  });
});
