import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Move, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface Props {
  file: File | null;
  saving?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => Promise<void>;
}

const VIEW_SIZE = 264;
const EXPORT_SIZE = 256; // 2x crisp source for backend 128x128 LANCZOS WebP

export const AvatarCropModal: React.FC<Props> = ({ file, saving = false, onCancel, onConfirm }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [err, setErr] = useState('');

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (!file) {
      setObjectUrl(null);
      setImgSize(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setImgSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setErr('');
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const metrics = useMemo(() => {
    if (!imgSize) return null;
    const baseScale = Math.max(VIEW_SIZE / imgSize.w, VIEW_SIZE / imgSize.h);
    const scale = baseScale * zoom;
    const drawW = imgSize.w * scale;
    const drawH = imgSize.h * scale;
    const maxOx = Math.max(0, (drawW - VIEW_SIZE) / 2);
    const maxOy = Math.max(0, (drawH - VIEW_SIZE) / 2);
    return { scale, drawW, drawH, maxOx, maxOy };
  }, [imgSize, zoom]);

  const clampOffset = (x: number, y: number, m = metrics) => {
    if (!m) return { x: 0, y: 0 };
    return {
      x: Math.max(-m.maxOx, Math.min(m.maxOx, x)),
      y: Math.max(-m.maxOy, Math.min(m.maxOy, y)),
    };
  };

  // Re-clamp when zoom decreases
  useEffect(() => {
    if (!metrics) return;
    setOffset((prev) => clampOffset(prev.x, prev.y, metrics));
  }, [metrics]);

  if (!file || !objectUrl) return null;

  const imgLeft = metrics ? (VIEW_SIZE - metrics.drawW) / 2 + offset.x : 0;
  const imgTop = metrics ? (VIEW_SIZE - metrics.drawH) / 2 + offset.y : 0;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!metrics) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current || !metrics) return;
    const dx = e.clientX - dragStartRef.current.px;
    const dy = e.clientY - dragStartRef.current.py;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy, metrics));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setDragging(false);
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    setZoom((prev) => Math.max(1, Math.min(3, Number((prev + delta).toFixed(2)))));
  };

  const handleApply = async () => {
    if (!imgRef.current || !metrics) return;
    setExporting(true);
    setErr('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo inicializar el lienzo de recorte.');

      const sx = -imgLeft / metrics.scale;
      const sy = -imgTop / metrics.scale;
      const sSize = VIEW_SIZE / metrics.scale;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(imgRef.current, sx, sy, sSize, sSize, 0, 0, EXPORT_SIZE, EXPORT_SIZE);

      const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen recortada.'))),
          'image/png'
        );
      });

      const croppedFile = new File([blob], 'avatar.png', { type: 'image/png' });
      await onConfirm(croppedFile);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error recortando la imagen');
    } finally {
      setExporting(false);
    }
  };

  const previewScale = (size: number) => size / VIEW_SIZE;
  const busy = exporting || saving;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-reveal-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="panel-elevated rounded-2xl max-w-lg w-full overflow-hidden animate-modal-in">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line-subtle flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-white">Encuadrar foto de perfil</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Arrastra la imagen y ajusta el zoom para elegir qué zona se mostrará.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cropper Stage */}
        <div className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
            {/* Interactive square crop viewport */}
            <div className="space-y-2 flex flex-col items-center">
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={handleWheel}
                style={{ width: VIEW_SIZE, height: VIEW_SIZE }}
                className={`relative overflow-hidden rounded-2xl bg-black/70 border border-white/15 select-none touch-none shadow-elevated ${
                  dragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <img
                  ref={imgRef}
                  src={objectUrl}
                  alt="Vista previa recorte"
                  draggable={false}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
                  }}
                  style={
                    metrics
                      ? {
                          width: `${metrics.drawW}px`,
                          height: `${metrics.drawH}px`,
                          transform: `translate3d(${imgLeft}px, ${imgTop}px, 0)`,
                        }
                      : { opacity: 0 }
                  }
                  className="absolute top-0 left-0 max-w-none pointer-events-none select-none"
                />

                {/* Rule-of-thirds subtle guide grid while dragging */}
                <div
                  className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
                    dragging ? 'opacity-100' : 'opacity-30'
                  }`}
                >
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                </div>

                {/* Inner crisp frame */}
                <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-accent/40" />
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <Move className="w-3 h-3 text-accent" />
                Arrastra para mover · Rueda para zoom
              </span>
            </div>

            {/* Live Avatar Previews */}
            <div className="flex sm:flex-col items-center gap-4">
              <div className="text-center space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Perfil</div>
                <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-white/15 bg-black/50 mx-auto">
                  {metrics && (
                    <img
                      src={objectUrl}
                      alt=""
                      draggable={false}
                      style={{
                        width: `${metrics.drawW * previewScale(64)}px`,
                        height: `${metrics.drawH * previewScale(64)}px`,
                        transform: `translate3d(${imgLeft * previewScale(64)}px, ${imgTop * previewScale(64)}px, 0)`,
                      }}
                      className="absolute top-0 left-0 max-w-none pointer-events-none"
                    />
                  )}
                </div>
              </div>

              <div className="text-center space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Sidebar</div>
                <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-white/15 bg-black/50 mx-auto">
                  {metrics && (
                    <img
                      src={objectUrl}
                      alt=""
                      draggable={false}
                      style={{
                        width: `${metrics.drawW * previewScale(32)}px`,
                        height: `${metrics.drawH * previewScale(32)}px`,
                        transform: `translate3d(${imgLeft * previewScale(32)}px, ${imgTop * previewScale(32)}px, 0)`,
                      }}
                      className="absolute top-0 left-0 max-w-none pointer-events-none"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Zoom Controls */}
          <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle flex items-center gap-3">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.2).toFixed(2))))}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              title="Alejar"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.02}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-cyan-400 cursor-pointer"
              aria-label="Zoom de imagen"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              title="Acercar"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <span className="font-mono text-[11px] text-slate-300 tabular-nums w-10 text-right">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px]"
              title="Centrar y restablecer zoom"
            >
              <RotateCcw className="w-3 h-3" />
              Centrar
            </button>
          </div>

          {err && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">{err}</div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-line-subtle bg-canvas/60 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !metrics}
            onClick={handleApply}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            {busy ? 'Guardando...' : 'Aplicar recorte y guardar'}
          </button>
        </div>
      </div>
    </div>
  );
};
