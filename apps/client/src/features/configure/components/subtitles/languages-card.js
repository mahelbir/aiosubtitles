'use client';

import {useSelector} from '@tanstack/react-form';
import {isEqual} from 'es-toolkit';
import {
  SUBTITLE_LANGUAGE_LIMIT_MAX,
  SUBTITLE_LANGUAGE_LIMIT_MIN,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN,
  USER_CONFIG_LANGUAGE_CODES_MAX,
  USER_CONFIG_LANGUAGE_CODES_MIN,
} from '@repo/shared/constants/user-config.js';
import {ArrayInput, ArrayItemActions} from '@/components/form/array-input';
import {FormField} from '@/components/form/form-field';
import {FormGrid} from '@/components/form/form-grid';
import {NumberInput} from '@/components/form/number-input';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {useFormContext} from '@/lib/form-context';
import {LanguagePicker} from './language-picker';

function LanguageListPicker({name, index}) {
  const form = useFormContext();
  const otherCodes = useSelector(
    form.store,
    state => state.values.languageCodes.toSpliced(index, 1),
    {compare: isEqual},
  );

  return (
    <LanguagePicker
      name={name}
      className="min-w-0 flex-1"
      hiddenLanguageCodes={otherCodes}
      label={`Language ${index + 1}`}
      placeholder="Choose a language…"
    />
  );
}

export function LanguagesCard() {
  const form = useFormContext();
  const lowerSyncLanguageLimit = value => {
    if (
      Number.isInteger(value) &&
      value >= SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN &&
      value < form.getFieldValue('subtitleSyncLanguageLimit')
    ) {
      form.setFieldValue('subtitleSyncLanguageLimit', value);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Languages</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Subtitles come in this order. Add at least one language.
        </p>
        <FormGrid>
          <FormField name="languageCodes" mode="array">
            <ArrayInput
              min={USER_CONFIG_LANGUAGE_CODES_MIN}
              max={USER_CONFIG_LANGUAGE_CODES_MAX}
              addLabel="Add language"
              createItem={() => null}
            >
              {({name, index}) => (
                <div className="flex items-end gap-2">
                  <LanguageListPicker name={name} index={index} />
                  <ArrayItemActions />
                </div>
              )}
            </ArrayInput>
          </FormField>
          <FormField
            name="subtitleLanguageLimit"
            className="col-span-12 @md/field-group:col-span-6"
          >
            <NumberInput
              label="Subtitles per language"
              min={SUBTITLE_LANGUAGE_LIMIT_MIN}
              max={SUBTITLE_LANGUAGE_LIMIT_MAX}
              onValueCommitted={lowerSyncLanguageLimit}
            />
          </FormField>
        </FormGrid>
      </CardContent>
    </Card>
  );
}
