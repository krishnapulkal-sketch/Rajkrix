import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

interface FieldProps {
  label?: string;
}

export function Input({ label, className = '', ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  if (!label) {
    return <input className={`form-input ${className}`.trim()} {...rest} />;
  }
  return (
    <div>
      <label className="form-label">{label}</label>
      <input className={`form-input ${className}`.trim()} {...rest} />
    </div>
  );
}

export function Textarea({ label, className = '', ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  if (!label) {
    return <textarea className={`form-input ${className}`.trim()} {...rest} />;
  }
  return (
    <div>
      <label className="form-label">{label}</label>
      <textarea className={`form-input ${className}`.trim()} {...rest} />
    </div>
  );
}

export function Select({ label, className = '', children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  if (!label) {
    return <select className={`form-select ${className}`.trim()} {...rest}>{children}</select>;
  }
  return (
    <div>
      <label className="form-label">{label}</label>
      <select className={`form-select ${className}`.trim()} {...rest}>{children}</select>
    </div>
  );
}

