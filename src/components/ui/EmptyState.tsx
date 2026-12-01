import React from 'react';
import { Inbox } from 'lucide-react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = ''
}) => {
  return (
    <div
      className={`py-10 px-6 text-center flex flex-col items-center justify-center ${className}`}
    >
      <div className="text-slate-300 mb-2 [&_svg]:w-6 [&_svg]:h-6">{icon || <Inbox className="w-6 h-6" />}</div>
      <h4 className="text-sm font-semibold text-slate-600">{title}</h4>
      {description && (
        <p className="text-xs text-slate-500 max-w-md mt-1 leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
