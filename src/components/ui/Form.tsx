'use client';

import React from 'react';
import {
  useForm,
  FormProvider,
  UseFormReturn,
  FieldValues,
  SubmitHandler,
  DefaultValues,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ZodSchema, ZodType } from 'zod';

export interface FormProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  children: React.ReactNode;
  onSubmit: SubmitHandler<TTransformedValues>;
  schema?: ZodSchema<TFieldValues>;
  defaultValues?: DefaultValues<TFieldValues>;
  className?: string;
  methods?: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  form?: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
}

export function Form<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  children,
  onSubmit,
  schema,
  defaultValues,
  className = '',
  methods: externalMethods,
  form,
}: FormProps<TFieldValues, TTransformedValues>) {
  const internalMethods = useForm<TFieldValues>({
    resolver: schema ? zodResolver(schema as ZodType<TFieldValues>) : undefined,
    defaultValues,
    mode: 'onBlur',
  });

  const methods = (form ?? externalMethods ?? internalMethods) as UseFormReturn<
    TFieldValues,
    unknown,
    TTransformedValues
  >;

  return (
    <FormProvider {...methods}>
      <form
        onSubmit={methods.handleSubmit(onSubmit)}
        className={className}
        noValidate
      >
        {children}
      </form>
    </FormProvider>
  );
}

export { useFormContext, useWatch } from 'react-hook-form';
export { FormField } from './FormField';
export { FormLabel } from './FormLabel';
export { FormMessage } from './FormMessage';
