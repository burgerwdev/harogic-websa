import { afterEach, describe, expect, it, vi } from 'vitest';
import * as S from '../core/store';
import { resetAll } from '../core/params';
import { renderAll } from '../render/spectrum';
import { batchRender, requestRender } from '../render/redraw';
import { plotRect } from '../render/plot';
import { axisDragMove, axisDragStart, resetAxisPreview } from '../ui/axisDrag';
import { graphMode } from '../ui/graphMode';
import { cancelMarqueePreview, updateMarqueePreview } from '../ui/spectrumZoomGestures';
import { __testSeedCapture, setView, zoomEnabled } from '../ui/spectrumViewport';
import { ctxRects, resetCtxCalls } from './setup';

afterEach(() => {
  cancelMarqueePreview();
  resetAxisPreview();
  __testSeedCapture(null);
  S.setFreqArray(null);
});

describe('spectrum selection drawing during a frequency-axis preview', () => {
  it('paints and clears the overview highlight during a drag, once per change', () => {
    resetAll();
    graphMode.confirm('std');
    S.setRtaMode(false);
    S.setSdrMode(false);
    S.setViewMode('std');
    S.setFreqArray(Float64Array.of(100, 200, 300));
    S.traces[0].powers = Float32Array.of(-70, -40, -70);
    __testSeedCapture({ lo: 100, hi: 300 });
    zoomEnabled.set(true);
    const overlay = document.createElement('canvas'), overview = document.createElement('canvas');
    overlay.id = 'spectrum-overlay';
    overview.id = 'zoom-overview';
    const clear = vi.fn(), stroke = vi.fn();
    Object.defineProperties(overview, { clientWidth: { value: 200 }, clientHeight: { value: 35 } });
    Object.defineProperty(overlay, 'getContext', { value: () => S.ctx });
    const overviewContext = Object.create(S.ctx, {
      clearRect: { value: clear }, strokeRect: { value: stroke },
    });
    Object.defineProperty(overview, 'getContext', { value: () => overviewContext });
    document.body.append(overlay, overview);
    try {
      const rect = plotRect();
      const x0 = rect.x + rect.w / 4;
      expect(updateMarqueePreview(x0, x0 + rect.w / 2)).toBe(true);
      batchRender(requestRender, true);
      expect(stroke).toHaveBeenCalledOnce();
      clear.mockClear();
      renderAll();
      expect(clear).toHaveBeenCalledOnce();
      clear.mockClear(); stroke.mockClear();
      expect(updateMarqueePreview(x0, rect.x + rect.w + 1)).toBe(true);
      batchRender(requestRender, true);
      expect(clear).toHaveBeenCalledOnce();
      expect(stroke).not.toHaveBeenCalled();
    } finally {
      overview.remove();
      overlay.remove();
      S.traces[0].powers = null;
    }
  });

  it.each([false, true])('keeps the rectangle under the pointer with existing zoom %s', zoom => {
    resetAll();
    graphMode.confirm('std');
    S.setRtaMode(false);
    S.setSdrMode(false);
    S.setFreqArray(Float64Array.from({ length: 101 }, (_, i) => 900e6 + i * 1e6));
    __testSeedCapture({ lo: 900e6, hi: 1000e6 });
    zoomEnabled.set(true);
    if (zoom) setView({ lo: 940e6, hi: 960e6 }, 1);
    const rect = plotRect();
    axisDragStart('x', 400, rect.y + rect.h + 10, rect);
    axisDragMove(600, rect.y + rect.h + 10);
    updateMarqueePreview(210, 410);
    resetCtxCalls();
    renderAll();
    expect(ctxRects).toContainEqual([210, rect.y, 200, rect.h]);
  });
});
