import {PageSection} from '@/components/common/page-section';
import {ManifestLinkCard} from './manifest-link-card';

const INSTALL_TITLE = 'Install';

export function InstallSection({manifestUrl}) {
  return (
    <PageSection title={INSTALL_TITLE} description="Install the addon.">
      <ManifestLinkCard manifestUrl={manifestUrl} />
    </PageSection>
  );
}

export function NewInstallSection() {
  return (
    <PageSection
      title={INSTALL_TITLE}
      description="Save to get your install link."
    />
  );
}
