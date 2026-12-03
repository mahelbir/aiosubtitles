import {Enum} from 'enum-plus';
import {
  DownloadIcon,
  LanguagesIcon,
  LayersIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  TimerIcon,
} from 'lucide-react';

export const ConfigureSection = Enum({
  SOURCES: {
    value: 'sources',
    label: 'Sources',
    icon: LayersIcon,
    fieldNames: [
      'subtitleSourceSwitchStates',
      'listImprovementSwitchStates',
      'credentials',
    ],
  },
  LANGUAGES: {
    value: 'languages',
    label: 'Languages',
    icon: LanguagesIcon,
    fieldNames: ['languageCodes', 'subtitleLanguageLimit'],
  },
  SYNC: {
    value: 'sync',
    label: 'Sync',
    icon: TimerIcon,
    fieldNames: [
      'isSubtitleSyncEnabled',
      'subtitleSyncLanguageLimit',
      'subtitleSyncHelperLanguage',
    ],
  },
  OPTIONS: {
    value: 'options',
    label: 'Options',
    icon: SlidersHorizontalIcon,
    fieldNames: ['subtitleNotePlacements', 'shouldKeepAssStyling'],
  },
  INSTALL: {
    value: 'install',
    label: 'Install',
    icon: DownloadIcon,
    fieldNames: [],
  },
  MANAGE: {
    value: 'manage',
    label: 'Manage',
    icon: Settings2Icon,
    fieldNames: [],
  },
});

export const CONFIGURE_SECTIONS = ConfigureSection.toList({
  extra: ({raw}) => ({icon: raw.icon, fieldNames: raw.fieldNames}),
});

export const SUBTITLE_SOURCE_TAB_URL_KEY = 'subtitleSource';

export function findFieldSection(fieldName) {
  return CONFIGURE_SECTIONS.find(section =>
    section.fieldNames.includes(fieldName),
  );
}
