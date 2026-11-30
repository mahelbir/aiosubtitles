'use client';

import {z} from 'zod';
import {changeUserConfigPasswordSchema} from '@repo/shared/schemas/user-config.js';
import {Form} from '@/components/form/form';
import {FormField} from '@/components/form/form-field';
import {FormGrid} from '@/components/form/form-grid';
import {SubmitButton} from '@/components/form/submit-button';
import {TextInput} from '@/components/form/text-input';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {appAlert} from '@/lib/app-alert';
import {useAppForm} from '@/lib/form';
import {useChangeUserConfigPassword} from '../../api';
import {getRepeatPasswordCheck} from '../../lib/repeat-password-check';

const changePasswordSchema = changeUserConfigPasswordSchema
  .extend({repeatNewPassword: z.string()})
  .check(getRepeatPasswordCheck('newPassword', 'repeatNewPassword'));

const HALF_FIELD_CLASS = 'col-span-12 @md/field-group:col-span-6';

export function ChangePasswordCard() {
  const changeMutation = useChangeUserConfigPassword({
    onSuccess: changed => {
      if (changed) {
        form.reset();
        void appAlert.warning(changed.message, {
          description:
            'Your addon URL has been updated. To continue receiving subtitles, reinstall the addon on every device where it is installed.',
        });
      }
    },
  });
  const form = useAppForm({
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      repeatNewPassword: '',
    },
    schema: changePasswordSchema,
    mutation: {
      mutateAsync: ({currentPassword, newPassword}) =>
        changeMutation.mutateAsync({currentPassword, newPassword}),
    },
  });

  return (
    <Form form={form} aria-label="Change password" autoComplete="off">
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
        </CardHeader>
        <CardContent>
          <FormGrid>
            <FormField name="currentPassword">
              <TextInput
                label="Current password"
                type="password"
                autoComplete="current-password"
              />
            </FormField>
            <FormField name="newPassword" className={HALF_FIELD_CLASS}>
              <TextInput
                label="New password"
                type="password"
                autoComplete="new-password"
              />
            </FormField>
            <FormField name="repeatNewPassword" className={HALF_FIELD_CLASS}>
              <TextInput
                label="Repeat new password"
                type="password"
                autoComplete="new-password"
              />
            </FormField>
          </FormGrid>
        </CardContent>
        <CardFooter>
          <SubmitButton>Change password</SubmitButton>
        </CardFooter>
      </Card>
    </Form>
  );
}
