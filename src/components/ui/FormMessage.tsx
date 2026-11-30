'use client';

import React from 'react';
import { useFormContext } from 'react-hook-form';
import { FormFieldContext } from './FormField';

interface FormMessageProps {
  error?: string;
  className?: string;
  type?: 'error' | 'success' | 'info';
}

export function FormMessage({
  error,
  className = '',
  type = 'error',
}: FormMessageProps) {
  const formContext = useFormContext();
  const fieldContext = React.useContext(FormFieldContext);
  const resolvedError = error ?? fieldContext.error ??
    (fieldContext.name && formContext.formState.errors[fieldContext.name]?.message as string | undefined);

  if (!resolvedError) return null;

  const typeStyles = {
    error: 'text-red-600 bg-red-50 border-red-200',
    success: 'text-green-600 bg-green-50 border-green-200',
    info: 'text-blue-600 bg-blue-50 border-blue-200',
  };

  return (
    <p
      className={`text-sm mt-1 ${typeStyles[type]} ${className}`}
      role="alert"
    >
      {resolvedError}
    </p>
  );
}
