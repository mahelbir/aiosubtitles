'use client';

import {useSelector} from '@tanstack/react-form';
import {SwitchField} from '@/components/form/switch-field';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {useFormContext} from '@/lib/form-context';

export function FileFormatCard() {
  const form = useFormContext();
  const shouldKeepAssStyling = useSelector(
    form.store,
    state => state.values.shouldKeepAssStyling,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>File format</CardTitle>
      </CardHeader>
      <CardContent>
        <SwitchField
          label="Keep ASS/SSA styling"
          description={
            shouldKeepAssStyling
              ? 'On: ASS and SSA subtitles keep their fonts, colors and positions. In Stremio, also turn on “Style ASS subtitles” in the player settings.'
              : 'Off: ASS and SSA subtitles come as plain SRT, which every player reads.'
          }
          checked={shouldKeepAssStyling}
          onCheckedChange={isChecked =>
            form.setFieldValue('shouldKeepAssStyling', isChecked)
          }
        />
      </CardContent>
    </Card>
  );
}
