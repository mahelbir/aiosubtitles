'use client';

import {useSelector} from '@tanstack/react-form';
import {
  SubtitleNote,
  SubtitleNotePlacement,
} from '@repo/shared/constants/subtitle-note.js';
import {PageSection} from '@/components/common/page-section';
import {FormField} from '@/components/form/form-field';
import {FormGrid} from '@/components/form/form-grid';
import {SelectInput} from '@/components/form/select-input';
import {SwitchField} from '@/components/form/switch-field';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {useFormContext} from '@/lib/form-context';
import {optionSource} from '@/lib/option-source';

const subtitleNoteList = SubtitleNote.toList();

const placementSource = optionSource.fixed(SubtitleNotePlacement.toList());

function SubtitleNotesCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Subtitle types</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Sources mark these subtitles. A subtitle without a mark is ranked
          normally.
        </p>
        <FormGrid>
          {subtitleNoteList.map(({value, label}) => (
            <FormField key={value} name={`subtitleNotePlacements.${value}`}>
              <SelectInput label={label} source={placementSource} required />
            </FormField>
          ))}
        </FormGrid>
      </CardContent>
    </Card>
  );
}

function AssStylingCard() {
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

export function OptionsSection() {
  return (
    <PageSection
      title="Options"
      description="Choose how the subtitle list looks."
    >
      <div className="flex flex-col gap-6">
        <SubtitleNotesCard />
        <AssStylingCard />
      </div>
    </PageSection>
  );
}
