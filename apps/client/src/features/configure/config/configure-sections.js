import {Enum} from 'enum-plus';
import {
  CaptionsIcon,
  DownloadIcon,
  LayersIcon,
  Settings2Icon,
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
  SUBTITLES: {
    value: 'subtitles',
    label: 'Subtitles',
    icon: CaptionsIcon,
    fieldNames: [
      'languageCodes',
      'subtitleLanguageLimit',
      'isSubtitleSyncEnabled',
      'subtitleSyncLanguageLimit',
      'subtitleSyncHelperLanguage',
      'subtitleNotePlacements',
      'shouldKeepAssStyling',
    ],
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
