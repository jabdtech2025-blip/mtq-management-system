import React from 'react';

export type ControlSize = 'sm' | 'md' | 'lg';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: React.ReactNode;
  helperText?: React.ReactNode;
  error?: string;
  controlSize?: ControlSize;
  leftIcon?: React.ReactNode;
  rightElement?: React.ReactNode;
  containerClassName?: string;
}

const inputSizeClasses: Record<ControlSize, string> = {
  sm: 'h-8 px-3 text-[13px] rounded-sm',
  md: 'h-10 md:h-9 px-3 text-sm rounded-md',
  lg: 'h-12 px-4 text-base rounded-md'
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      error,
      controlSize = 'md',
      leftIcon,
      rightElement,
      containerClassName = '',
      className = '',
      id,
      ...rest
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;

    return (
      <div className={containerClassName || 'w-full'}>
        {label && (
          <label
            htmlFor={inputId}
            className="f-label block text-sm text-slate-700 mb-1.5"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="absolute left-3 text-slate-500 pointer-events-none flex items-center [&_svg]:w-4 [&_svg]:h-4">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error)}
            // Tanpa label terlihat: placeholder dipakai sebagai nama aksesibel (pembaca layar)
            aria-label={
              !label && !rest['aria-labelledby'] && typeof rest.placeholder === 'string'
                ? rest.placeholder.replace(/[.…]+$/, '')
                : undefined
            }
            className={`w-full bg-white text-slate-900 placeholder:text-slate-400 border transition-colors duration-150 ease-out focus:outline-none focus:ring-[3px] focus:ring-slate-300/60 focus:border-slate-400 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
              error ? 'border-rose-500 focus:border-rose-600 focus:ring-rose-500/20' : 'border-slate-200'
            } ${inputSizeClasses[controlSize]} ${leftIcon ? 'pl-9' : ''} ${
              rightElement ? 'pr-9' : ''
            } ${className}`}
            {...rest}
          />
          {rightElement && (
            <div className="absolute right-2.5 flex items-center text-slate-500">
              {rightElement}
            </div>
          )}
        </div>
        {error ? (
          <p className="mt-1 text-xs font-medium text-rose-700">{error}</p>
        ) : helperText ? (
          <p className="mt-1 text-xs text-slate-500">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
