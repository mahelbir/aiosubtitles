import {PageSection} from '@/components/common/page-section';
import {BackupCard, NewBackupCard} from './backup-card';
import {ChangePasswordCard} from './change-password-card';
import {DeleteConfigurationCard} from './delete-configuration-card';

const MANAGE_TITLE = 'Manage';

export function ManageSection() {
  return (
    <PageSection
      title={MANAGE_TITLE}
      description="Back up, protect or delete this configuration."
    >
      <div className="flex flex-col gap-6">
        <BackupCard />
        <ChangePasswordCard />
        <DeleteConfigurationCard />
      </div>
    </PageSection>
  );
}

export function NewManageSection() {
  return (
    <PageSection
      title={MANAGE_TITLE}
      description="Bring in settings from a backup."
    >
      <NewBackupCard />
    </PageSection>
  );
}
