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

export const Tabs: React.FC<TabsProps> = ({
  items,
  activeTab,
  onChange,
  accent = 'emerald',
  variant = 'segmented',
  ariaLabel,
  className = ''
}) => {
  const activeTextClass = accent === 'purple' ? 'text-purple-900' : 'text-emerald-900';
  const activeUnderlineClass =
    accent === 'purple'
      ? 'border-purple-800 text-purple-900'
      : 'border-emerald-800 text-emerald-900';
  const activeBadgeClass =
    accent === 'purple' ? 'bg-purple-100 text-purple-900' : 'bg-emerald-100 text-emerald-900';

  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`flex items-center gap-6 border-b border-slate-200 ${className}`}
      >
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
              className={`inline-flex items-center gap-2 pb-2.5 pt-1 text-sm font-semibold border-b-2 -mb-px transition-colors duration-150 cursor-pointer select-none whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                isActive
                  ? activeUnderlineClass
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
            >
              {item.icon && <span className="[&_svg]:w-4 [&_svg]:h-4 shrink-0">{item.icon}</span>}
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded text-xs font-mono tabular-nums leading-none ${
                    isActive ? activeBadgeClass : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md ${className}`}
    >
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
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-sm text-xs font-bold transition-all duration-150 ease-out cursor-pointer select-none whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
              isActive
                ? `bg-white ${activeTextClass} shadow-sm border border-slate-200`
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50 border border-transparent'
            }`}
          >
            {item.icon && <span className="[&_svg]:w-4 [&_svg]:h-4 shrink-0">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`px-1.5 py-0.5 rounded-sm text-xs font-mono tabular-nums ${
                  isActive ? activeBadgeClass : 'bg-slate-200 text-slate-700'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
