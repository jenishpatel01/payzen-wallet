"use client";

import { useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clampOffset, coverScale, MAX_ZOOM, MIN_ZOOM, renderCrop, sourceRect, type Offset } from "@/lib/image";

const VIEWPORT = 256;

/**
 * Square crop of a loaded picture. Drag (mouse, touch or pen) or use the arrow keys to move it,
 * the slider, the buttons or the wheel to zoom. Nothing animates, so there is nothing to reduce.
 */
export function AvatarCropper({ img, onCancel, onDone }: { img: HTMLImageElement; onCancel: () => void; onDone: (dataUrl: string) => void }) {
  const size = { width: img.naturalWidth, height: img.naturalHeight };
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const drag = useRef<{ id: number; x: number; y: number; start: Offset } | null>(null);
  const [dragging, setDragging] = useState(false);

  const move = (next: Offset, z = zoom) => setOffset(clampOffset(size, VIEWPORT, z, next));
  const zoomTo = (z: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    setZoom(next);
    setOffset((o) => clampOffset(size, VIEWPORT, next, o));
  };
  const scale = coverScale(size, VIEWPORT) * zoom;

  return (
    <div className="space-y-4">
      <div
        role="application"
        aria-label="Picture crop. Drag or use the arrow keys to move the picture; plus and minus zoom."
        tabIndex={0}
        className="relative mx-auto touch-none select-none overflow-hidden rounded-full bg-mist outline-none ring-emerald focus-visible:ring-4"
        style={{ width: VIEWPORT, height: VIEWPORT, cursor: dragging ? "grabbing" : "grab" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: offset };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d?.id === e.pointerId) move({ x: d.start.x + e.clientX - d.x, y: d.start.y + e.clientY - d.y });
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onWheel={(e) => zoomTo(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 40 : 10;
          const keys: Record<string, () => void> = {
            ArrowLeft: () => move({ ...offset, x: offset.x + step }),
            ArrowRight: () => move({ ...offset, x: offset.x - step }),
            ArrowUp: () => move({ ...offset, y: offset.y + step }),
            ArrowDown: () => move({ ...offset, y: offset.y - step }),
            "+": () => zoomTo(zoom + 0.25),
            "=": () => zoomTo(zoom + 0.25),
            "-": () => zoomTo(zoom - 0.25),
          };
          if (keys[e.key]) {
            e.preventDefault();
            keys[e.key]();
          }
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img.src}
          alt=""
          draggable={false}
          className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
          style={{ width: size.width * scale, height: size.height * scale, transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }}
        />
      </div>

      <div className="flex items-center gap-3">
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom out" onClick={() => zoomTo(zoom - 0.25)} disabled={zoom <= MIN_ZOOM}>
          <Minus />
        </Button>
        <input
          type="range"
          aria-label="Zoom"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(e) => zoomTo(Number(e.target.value))}
          className="h-2 flex-1 cursor-pointer accent-[var(--color-emerald)]"
        />
        <Button type="button" size="icon" variant="ghost" aria-label="Zoom in" onClick={() => zoomTo(zoom + 0.25)} disabled={zoom >= MAX_ZOOM}>
          <Plus />
        </Button>
      </div>

      <div className="flex gap-2">
        <Button type="button" variant="soft" onClick={onCancel}>
          Back
        </Button>
        <Button type="button" className="flex-1" onClick={() => onDone(renderCrop(img, sourceRect(size, VIEWPORT, zoom, offset)))}>
          Use this picture
        </Button>
      </div>
    </div>
  );
}
