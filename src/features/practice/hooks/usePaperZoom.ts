import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const PREFERENCE = 'questpilot.paper-zoom';
const MINIMUM = 70;
const MAXIMUM = 180;
const DEFAULT = 100;
const STEP = 10;

function readZoom() {
  try {
    const saved = Number(localStorage.getItem(PREFERENCE));
    return saved >= MINIMUM && saved <= MAXIMUM ? saved : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function usePaperZoom(viewport: RefObject<HTMLDivElement>) {
  const [zoom, setZoom] = useState(readZoom);
  const current = useRef(zoom);

  const changeZoom = useCallback(
    (next: number, pointer?: { x: number; y: number }) => {
      const pane = viewport.current;
      if (!pane) return;
      const oldZoom = current.current;
      const newZoom = Math.max(MINIMUM, Math.min(MAXIMUM, next));
      if (newZoom === oldZoom) return;
      const paneRect = pane.getBoundingClientRect();
      const point = pointer ?? {
        x: paneRect.left + paneRect.width / 2,
        y: paneRect.top + paneRect.height / 2,
      };
      const item = document.elementFromPoint(point.x, point.y)?.closest('article');
      const anchor = item && pane.contains(item) ? item : undefined;
      const offset = anchor ? point.y - anchor.getBoundingClientRect().top : 0;
      const oldScroll = pane.scrollTop;
      pane.style.setProperty('--paper-zoom', String(newZoom / 100));
      if (anchor) {
        pane.scrollTop +=
          anchor.getBoundingClientRect().top + (offset * newZoom) / oldZoom - point.y;
      } else {
        pane.scrollTop = (oldScroll * newZoom) / oldZoom;
      }
      current.current = newZoom;
      setZoom(newZoom);
      try {
        localStorage.setItem(PREFERENCE, String(newZoom));
      } catch {
        /* In-memory setting remains usable. */
      }
    },
    [viewport],
  );

  useEffect(() => {
    const pane = viewport.current;
    if (!pane) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      changeZoom(current.current - Math.sign(event.deltaY) * STEP, {
        x: event.clientX,
        y: event.clientY,
      });
    };
    pane.addEventListener('wheel', onWheel, { passive: false });
    return () => pane.removeEventListener('wheel', onWheel);
  }, [changeZoom, viewport]);

  return {
    zoom,
    style: { '--paper-zoom': zoom / 100 } as React.CSSProperties,
    canZoomIn: zoom < MAXIMUM,
    canZoomOut: zoom > MINIMUM,
    zoomIn: () => changeZoom(current.current + STEP),
    zoomOut: () => changeZoom(current.current - STEP),
    resetZoom: () => changeZoom(DEFAULT),
  };
}
