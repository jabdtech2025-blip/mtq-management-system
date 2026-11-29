import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Lebar panel kanan yang bisa digeser (pembatas di antara dua panel).
 *
 * - `width` null = memakai lebar bawaan dari kelas CSS (responsif).
 * - Lebar disimpan per perangkat (localStorage) dan dibatasi agar kedua panel tetap terlihat.
 * - Hanya aktif pada layar lebar (`minViewport`); di layar kecil tampilan tetap bertumpuk.
 */
export function useResizablePanel(options: {
  storageKey: string;
  minWidth?: number;
  maxWidth?: number;
  /** Lebar minimum yang harus tersisa untuk panel kiri */
  minOtherWidth?: number;
  minViewport?: number;
}) {
  const { storageKey, minWidth = 340, maxWidth = 900, minOtherWidth = 380, minViewport = 768 } = options;
  const containerRef = useRef<HTMLDivElement>(null);
  const [isWide, setIsWide] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= minViewport
  );
  const [width, setWidth] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const n = raw ? Number(raw) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  });
  const [dragging, setDragging] = useState(false);

  const clamp = useCallback(
    (value: number) => {
      const containerWidth = containerRef.current?.getBoundingClientRect().width || window.innerWidth;
      const upper = Math.max(minWidth, Math.min(maxWidth, containerWidth - minOtherWidth));
      return Math.round(Math.min(upper, Math.max(minWidth, value)));
    },
    [minWidth, maxWidth, minOtherWidth]
  );

  const save = useCallback(
    (value: number | null) => {
      try {
        if (value === null) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, String(value));
      } catch {
        // penyimpanan tidak tersedia: lebar tetap berlaku selama halaman terbuka
      }
    },
    [storageKey]
  );

  useEffect(() => {
    const onResize = () => {
      setIsWide(window.innerWidth >= minViewport);
      setWidth((w) => (w === null ? w : clamp(w)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [minViewport, clamp]);

  const widthFromPointer = useCallback(
    (clientX: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return clamp(rect.right - clientX);
    },
    [clamp]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!isWide) return;
      e.preventDefault();
      setDragging(true);
      const target = e.currentTarget;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        /* abaikan */
      }
      let latest: number | null = null;
      const move = (ev: PointerEvent) => {
        const next = widthFromPointer(ev.clientX);
        if (next !== null) {
          latest = next;
          setWidth(next);
        }
      };
      const up = () => {
        setDragging(false);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (latest !== null) save(latest);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
    [isWide, widthFromPointer, save]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (!isWide) return;
      const step = e.shiftKey ? 60 : 20;
      const current = width ?? containerRef.current?.querySelector<HTMLElement>('[data-resizable-panel]')?.getBoundingClientRect().width ?? 440;
      let next: number | null = null;
      // Panah kiri = panel kanan melebar (pembatas bergeser ke kiri)
      if (e.key === 'ArrowLeft') next = clamp(current + step);
      if (e.key === 'ArrowRight') next = clamp(current - step);
      if (next !== null) {
        e.preventDefault();
        setWidth(next);
        save(next);
      }
    },
    [isWide, width, clamp, save]
  );

  const reset = useCallback(() => {
    setWidth(null);
    save(null);
  }, [save]);

  return {
    containerRef,
    /** Gaya untuk panel kanan; kosong = lebar bawaan */
    panelStyle: isWide && width !== null ? { width: `${width}px` } : undefined,
    width: isWide ? width : null,
    isWide,
    dragging,
    separatorProps: {
      role: 'separator' as const,
      'aria-orientation': 'vertical' as const,
      'aria-label': 'Geser untuk mengatur lebar panel mushaf dan panel penilaian',
      title: 'Geser untuk mengatur lebar. Klik dua kali untuk kembali ke ukuran bawaan.',
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
      onDoubleClick: reset
    },
    reset
  };
}
