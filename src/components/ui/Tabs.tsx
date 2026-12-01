import React from 'react';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  testId?: string;
}

export interface TabsProps {
  items: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  accent?: 'emerald' | 'purple';
  variant?: 'segmented' | 'underline';
  ariaLabel?: string;
  className?: string;
}

/**
 * Tab standar (DESIGN.md §4.5): satu gaya garis bawah, satu baris, bisa digeser bila tidak muat.
 * `variant` dan `accent` dipertahankan agar pemanggil lama tetap jalan, tetapi tampilannya sama.
 */
export const Tabs: React.FC<TabsProps> = ({ items, activeTab, onChange, ariaLabel, className = '' }) => {
  return (
    <div className={`border-b border-slate-200 overflow-x-auto [scrollbar-width:thin] ${className}`}>
      <div role="tablist" aria-label={ariaLabel} className="flex items-end gap-1 min-w-max">
        {items.map((item) => {
          const isActive = item.id === activeTab;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              disabled={item.disabled}
              data-testid={item.testId}
              onClick={() => onChange(item.id)}
              className={`inline-flex items-center gap-2 h-10 px-3.5 -mb-px border-b-2 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:w-4 [&_svg]:h-4 ${
                isActive
                  ? 'border-emerald-700 text-emerald-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
            >
              {item.icon && <span className="shrink-0 inline-flex">{item.icon}</span>}
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`h-5 min-w-5 px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                    isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
