'use client';

import React from 'react';
import {
  Control,
  Controller,
  ControllerRenderProps,
  FieldPath,
  FieldValues,
  Resolver,
  useFormContext,
} from 'react-hook-form';

export const FormFieldContext = React.createContext<{
  name?: string;
  error?: string;
}>({});

export interface FormFieldProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> {
  name: TName;
  control?: Control<TFieldValues, unknown, TTransformedValues>;
  children?: (field: ControllerRenderProps<TFieldValues, TName> & {
    error?: string;
  }) => React.ReactNode;
  render?: (props: {
    field: ControllerRenderProps<TFieldValues, TName>;
    error?: string;
  }) => React.ReactNode;
}

export function FormField<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>({
  name,
  control,
  children,
  render,
}: FormFieldProps<TFieldValues, TTransformedValues, TName>) {
  const formContext = useFormContext<TFieldValues, unknown, TTransformedValues>();
  const resolvedControl = (control ?? formContext.control) as Control<
    TFieldValues,
    unknown,
    TTransformedValues
  >;

  return (
    <Controller
      name={name}
      control={resolvedControl as Control<TFieldValues>}
      render={({ field }) => {
        const error = formContext.formState.errors[name]?.message as
          | string
          | undefined;

        return (
          <FormFieldContext.Provider value={{ name: String(name), error }}>
            {render
              ? render({ field, error })
              : children
                ? children({ ...field, error })
                : null}
          </FormFieldContext.Provider>
        );
      }}
    />
  );
}
