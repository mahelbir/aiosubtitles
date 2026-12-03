'use client';

import {useSelector} from '@tanstack/react-form';
import {clamp} from 'es-toolkit';
import {
  SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN,
} from '@repo/shared/constants/user-config.js';
import {FormField} from '@/components/form/form-field';
import {FormGrid} from '@/components/form/form-grid';
import {NumberInput} from '@/components/form/number-input';
import {SwitchField} from '@/components/form/switch-field';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {useFormContext} from '@/lib/form-context';
import {LanguagePicker} from './language-picker';

const HALF_FIELD_CLASS = 'col-span-12 @md/field-group:col-span-6';

export function AutomaticSyncCard() {
  const form = useFormContext();
  const isSubtitleSyncEnabled = useSelector(
    form.store,
    state => state.values.isSubtitleSyncEnabled,
  );
  const subtitleLanguageLimit = useSelector(
    form.store,
    state => state.values.subtitleLanguageLimit,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automatic sync</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <SwitchField
          label="Sync subtitles to the video"
          checked={isSubtitleSyncEnabled}
          onCheckedChange={isChecked =>
            form.setFieldValue('isSubtitleSyncEnabled', isChecked)
          }
        />
        <FormGrid>
          <FormField
            name="subtitleSyncLanguageLimit"
            className={HALF_FIELD_CLASS}
          >
            <NumberInput
              label="Synced subtitles per language"
              help="Synced subtitles count toward the subtitles per language. Background downloads for sync spend a source’s quota only while its “Improve the list” switch is on."
              min={SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN}
              max={clamp(
                subtitleLanguageLimit ?? SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX,
                SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN,
                SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX,
              )}
              disabled={!isSubtitleSyncEnabled}
            />
          </FormField>
          <LanguagePicker
            name="subtitleSyncHelperLanguage"
            className={HALF_FIELD_CLASS}
            label="Sync helper language"
            placeholder="Off"
            help="Searched only to find a sync reference, never listed. Its searches and downloads spend a source’s quota only while its “Improve the list” switch is on."
            disabled={!isSubtitleSyncEnabled}
          />
        </FormGrid>
      </CardContent>
    </Card>
  );
}
