'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { ResumeLivePreview } from './resume-panel';

export function ScaledPaperPreview({
  resumeData,
  style,
  barLeft,
  busy = false,
  busyLabel = 'Agent updating preview…',
  showControls = true,
  overrideContent,
  emptyNode,
}: {
  resumeData?: StructuredResume;
  style: ResumeStyle;
  barLeft?: ReactNode;
  busy?: boolean;
  busyLabel?: string;
  showControls?: boolean;
  overrideContent?: ReactNode;
  emptyNode: ReactNode;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualZoom, setManualZoom] = useState(75);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [sheetHeight, setSheetHeight] = useState(0);

  const paperW = style.pageSize === 'letter' ? 816 : 794;
  const paperH = style.pageSize === 'letter' ? 1056 : 1123;

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setCanvasSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = sheetRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      setSheetHeight(0);
      return;
    }
    const update = () => setSheetHeight(el.scrollHeight || paperH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [resumeData, style, paperH, overrideContent]);

  const availW = Math.max(240, canvasSize.width - 36);
  const availH = Math.max(300, canvasSize.height - 36);
  const fitScale = Math.min(1.15, Math.max(0.35, Math.min(availW / paperW, availH / paperH)));
  const effectiveScale = zoomMode === 'fit' ? (canvasSize.width ? fitScale : 0.65) : manualZoom / 100;
  const zoomPercent = Math.round(effectiveScale * 100);
  const actualSheetH = Math.max(paperH, sheetHeight || paperH);
  const pageCount = resumeData && !overrideContent ? Math.max(1, Math.ceil((actualSheetH - 14) / paperH)) : 1;

  return (
    <div className="overleaf-right">
      <div className="overleaf-preview-bar">
        <div className="overleaf-bar-left">{barLeft}</div>
        {showControls && resumeData && !overrideContent && (
          <div className="overleaf-zoom">
            <span
              className={pageCount > 1 ? 'ov-page-pill warn' : 'ov-page-pill'}
              title={pageCount > 1 ? 'Overflows 1 page — PDF export auto-fits slightly or make spacing compact' : 'Fits on 1 page'}
            >
              {pageCount > 1 ? `1 / ${pageCount} pgs` : '1 / 1'}
            </span>
            <button
              type="button"
              className="ov-tool-btn"
              aria-label="Zoom out"
              onClick={() => {
                const base = zoomMode === 'fit' ? zoomPercent : manualZoom;
                setZoomMode('manual');
                setManualZoom(Math.max(40, Math.round(base / 5) * 5 - 10));
              }}
            >
              <Minus size={13} />
            </button>
            <span className="ov-zoom-val">{zoomPercent}%</span>
            <button
              type="button"
              className="ov-tool-btn"
              aria-label="Zoom in"
              onClick={() => {
                const base = zoomMode === 'fit' ? zoomPercent : manualZoom;
                setZoomMode('manual');
                setManualZoom(Math.min(140, Math.round(base / 5) * 5 + 10));
              }}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className={zoomMode === 'fit' ? 'ov-fit-btn active' : 'ov-fit-btn'}
              title="Fit whole page into view"
              onClick={() => setZoomMode('fit')}
            >
              Fit
            </button>
          </div>
        )}
      </div>

      <div
        ref={canvasRef}
        className={busy ? 'overleaf-preview-canvas updating' : 'overleaf-preview-canvas'}
      >
        {busy && (
          <div className="cv-updating-badge" role="status">
            {busyLabel}
          </div>
        )}
        {overrideContent ? (
          <div className="overleaf-override-wrap">{overrideContent}</div>
        ) : resumeData ? (
          <div
            className="overleaf-preview-sizer"
            style={{
              width: `${Math.round(paperW * effectiveScale)}px`,
              height: `${Math.round(actualSheetH * effectiveScale)}px`,
            }}
          >
            <div
              ref={sheetRef}
              className="overleaf-preview-scale"
              style={{
                width: `${paperW}px`,
                transform: `scale(${effectiveScale})`,
                transformOrigin: 'top left',
              }}
            >
              <ResumeLivePreview data={resumeData} style={style} paperMode />
              {pageCount > 1 && (
                <div
                  className="ov-page-break-line"
                  style={{ top: `${paperH}px` }}
                  aria-hidden="true"
                >
                  <span>Page 1 ends here (PDF export auto-fits slightly)</span>
                </div>
              )}
            </div>
          </div>
        ) : (
          emptyNode
        )}
      </div>
    </div>
  );
}
