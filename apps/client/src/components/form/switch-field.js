'use client';

import {useId} from 'react';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@/components/ui/field';
import {Switch} from '@/components/ui/switch';

export function SwitchField({label, description, ...switchProps}) {
  const switchId = useId();
  const descriptionId = useId();

  return (
    <Field orientation="horizontal">
      <Switch
        {...switchProps}
        id={switchId}
        nativeButton
        render={<button type="button" />}
        aria-describedby={description ? descriptionId : undefined}
      />
      {description ? (
        <FieldContent>
          <FieldLabel htmlFor={switchId}>{label}</FieldLabel>
          <FieldDescription id={descriptionId}>{description}</FieldDescription>
        </FieldContent>
      ) : (
        <FieldLabel htmlFor={switchId}>{label}</FieldLabel>
      )}
    </Field>
  );
}
