'use client';

import {compact} from 'es-toolkit';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {FormField} from '@/components/form/form-field';
import {SelectInput} from '@/components/form/select-input';
import {getIntlFormatter} from '@/lib/intl';
import {optionSource} from '@/lib/option-source';
import {isSameText} from '@/lib/search';

const NO_LANGUAGE_CODES = [];

function toLanguageLabel(label, nativeName) {
  return isSameText(label, nativeName) ? label : `${label} (${nativeName})`;
}

const languageOptions = SubtitleLanguage.toList({
  extra: ({value, label, raw}) => ({
    label: toLanguageLabel(label, raw.nativeName),
    keywords: compact([value, raw.iso6391]),
  }),
}).toSorted((first, second) =>
  getIntlFormatter(Intl.Collator).compare(first.label, second.label),
);

export function LanguagePicker({
  name,
  className,
  hiddenLanguageCodes = NO_LANGUAGE_CODES,
  ...props
}) {
  const source = optionSource.fixed(
    languageOptions.filter(
      option => !hiddenLanguageCodes.includes(option.value),
    ),
  );

  return (
    <FormField name={name} className={className}>
      <SelectInput source={source} {...props} />
    </FormField>
  );
}
