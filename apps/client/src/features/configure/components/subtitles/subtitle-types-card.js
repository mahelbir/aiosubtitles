import {
  SubtitleNote,
  SubtitleNotePlacement,
} from '@repo/shared/constants/subtitle-note.js';
import {FormField} from '@/components/form/form-field';
import {FormGrid} from '@/components/form/form-grid';
import {SelectInput} from '@/components/form/select-input';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {optionSource} from '@/lib/option-source';

const subtitleNoteList = SubtitleNote.toList();

const placementSource = optionSource.fixed(SubtitleNotePlacement.toList());

export function SubtitleTypesCard() {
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
            <FormField
              key={value}
              name={`subtitleNotePlacements.${value}`}
              className="col-span-12 @xl/field-group:col-span-4"
            >
              <SelectInput label={label} source={placementSource} required />
            </FormField>
          ))}
        </FormGrid>
      </CardContent>
    </Card>
  );
}
