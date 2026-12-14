import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

let openModalCount = 0;
let savedBodyOverflow = '';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  isBusy?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
  headerBgClass?: string;
  /** Teks/elemen di sisi kiri footer (mis. keterangan), tombol tetap di kanan. */
  footerStart?: React.ReactNode;
  /** Elemen tambahan di header, sebelum tombol tutup (mis. navigasi halaman). */
  headerExtra?: React.ReactNode;
  /** Kelas tambahan/pengganti untuk area isi. */
  bodyClassName?: string;
  /**
   * Lebar standar (DESIGN.md §4.9): sm 480px (konfirmasi), md 720px (form), lg 1000px (tabel/undian).
   * Bila diisi, menggantikan maxWidthClass.
   */
  size?: 'sm' | 'md' | 'lg';
}

const MODAL_WIDTH = { sm: 'max-w-[480px]', md: 'max-w-[720px]', lg: 'max-w-[1000px]' } as const;

/**
 * Komponen Modal / Dialog Aksesibel:
 * - role="dialog" & aria-modal="true"
 * - Fokus terkunci (focus trap) di dalam modal saat terbuka
 * - Tutup dengan tombol Escape
 * - Overlay menggunakan .surface-glass-dark (dengan fallback solid)
 * - Radius --radius-xl (20px) dan bayangan --shadow-lg
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-lg',
  isBusy = false,
  footer,
  children,
  headerBgClass = 'bg-white',
  footerStart,
  headerExtra,
  bodyClassName = 'px-4 py-4 md:px-6 md:py-5',
  size
}) => {
  const widthClass = size ? MODAL_WIDTH[size] : maxWidthClass;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const onCloseRef = useRef(onClose);
  const isBusyRef = useRef(isBusy);
  onCloseRef.current = onClose;
  isBusyRef.current = isBusy;

  useEffect(() => {
    if (!isOpen) return;

    const previousActiveElement = document.activeElement as HTMLElement | null;

    if (openModalCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalCount += 1;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isBusyRef.current) {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusableElements = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey) {
          if (document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }
      if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
        previousActiveElement.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center surface-glass-dark p-4 transition-opacity duration-200 ease-out"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={`bg-white rounded-2xl shadow-xl border border-slate-200/80 w-full ${widthClass} max-h-[90vh] flex flex-col overflow-hidden transition-transform duration-200 ease-out`}
      >
        {/* Sticky Header */}
        <div
          className={`px-4 py-4 md:px-6 md:py-5 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0 ${headerBgClass}`}
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {icon && <div className="shrink-0">{icon}</div>}
            <div className="min-w-0">
              <h3 id={titleId} className="font-bold text-slate-900 text-base md:text-lg leading-snug line-clamp-2 break-words">
                {title}
              </h3>
              {subtitle && <div className="text-[13px] text-slate-500 mt-0.5">{subtitle}</div>}
            </div>
          </div>
          {headerExtra && <div className="shrink-0 flex items-center gap-2 self-center">{headerExtra}</div>}
          <button
            type="button"
            onClick={() => {
              if (!isBusy) onClose();
            }}
            disabled={isBusy}
            aria-label="Tutup modal"
            className="text-slate-400 hover:text-slate-600 p-2 -mr-2 -mt-1 rounded-sm hover:bg-slate-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className={`overflow-y-auto flex-1 ${bodyClassName}`}>{children}</div>

        {/* Sticky Footer */}
        {footer && (
          <div className="px-4 py-3.5 md:px-6 md:py-4 bg-slate-50 border-t border-slate-200/80 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            {footerStart && (
              <div className="mr-auto min-w-0 text-xs text-slate-500 basis-full sm:basis-0 sm:flex-1">{footerStart}</div>
            )}
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export const Dialog = Modal;
