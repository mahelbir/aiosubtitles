import {PageSection} from '@/components/common/page-section';
import {AutomaticSyncCard} from './automatic-sync-card';
import {FileFormatCard} from './file-format-card';
import {LanguagesCard} from './languages-card';
import {SubtitleTypesCard} from './subtitle-types-card';

export function SubtitlesSection() {
  return (
    <PageSection
      title="Subtitles"
      description="Choose your languages, sync and how the subtitle list looks."
    >
      <div className="flex flex-col gap-6">
        <LanguagesCard />
        <AutomaticSyncCard />
        <SubtitleTypesCard />
        <FileFormatCard />
      </div>
    </PageSection>
  );
}
