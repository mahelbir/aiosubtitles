'use client';

import {useRef, useState} from 'react';
import {useSelector} from '@tanstack/react-form';
import {useQueryClient} from '@tanstack/react-query';
import {DownloadIcon, UploadIcon} from 'lucide-react';
import {toast} from 'react-toastify/unstyled';
import {
  createUserConfigBackup,
  readUserConfigBackup,
} from '@repo/shared/lib/user-config-backup.js';
import {SwitchField} from '@/components/form/switch-field';
import {Button} from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {appAlert} from '@/lib/app-alert';
import {formatDateTime} from '@/lib/datetime';
import {downloadFile} from '@/lib/file-download';
import {hasUnsavedChanges} from '@/lib/form';
import {useFormContext} from '@/lib/form-context';
import {ensureSubtitleSources} from '../../api';
import {useLoadedUserConfig} from '../../hooks/use-loaded-user-config';
import {useStoredCredentials} from '../../hooks/use-stored-credentials';
import {
  getUserConfigBackupFileName,
  toImportedFormValues,
  toLeftOutCredentialsText,
  toSkippedEntriesText,
} from '../../lib/user-config-backup';

const BACKUP_DESCRIPTION =
  'A file loaded here fills the form. Save applies it.';

function confirmReplace() {
  return appAlert.confirmDangerous('You have unsaved changes.', {
    description: 'The file replaces them.',
    confirmButtonText: 'Import',
  });
}

async function readBackupFile(file, queryClient) {
  const [backupText, subtitleSourceOptions] = await Promise.all([
    file.text(),
    ensureSubtitleSources(queryClient),
  ]);
  return {
    backupRead: readUserConfigBackup(backupText, {subtitleSourceOptions}),
    subtitleSourceOptions,
  };
}

function ImportBackupButton() {
  const form = useFormContext();
  const storedCredentials = useStoredCredentials();
  const queryClient = useQueryClient();
  const fileInputRef = useRef(null);

  const importBackupFile = async file => {
    if (file.size > 2 ** 20) {
      toast.error('The file is too large to be a backup.');
      return;
    }
    let backupFile;
    try {
      backupFile = await readBackupFile(file, queryClient);
    } catch (error) {
      toast.error(error.message);
      return;
    }
    const {backupRead, subtitleSourceOptions} = backupFile;
    if (!backupRead.success) {
      toast.error(
        `The file could not be imported. ${backupRead.error.issues[0].message}.`,
      );
      return;
    }
    if (hasUnsavedChanges(form.state) && !(await confirmReplace())) {
      return;
    }
    const {userConfigBackup, skippedEntries} = backupRead.data;
    const importedValues = toImportedFormValues(userConfigBackup.userConfig, {
      formValues: form.state.values,
      subtitleSourceOptions,
      storedCredentials,
    });
    for (const [fieldName, fieldValue] of Object.entries(importedValues)) {
      form.setFieldValue(fieldName, fieldValue);
    }
    toast.success(
      `Settings loaded from the backup of ${formatDateTime(userConfigBackup.exportedAt)}. Save to apply them.`,
    );
    const skippedEntriesText = toSkippedEntriesText(skippedEntries);
    if (skippedEntriesText) {
      toast.warning(skippedEntriesText);
    }
  };

  const chooseFile = event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) {
      void importBackupFile(file);
    }
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={chooseFile}
      />
      <Button variant="outline" onClick={() => fileInputRef.current.click()}>
        <UploadIcon data-icon="inline-start" />
        Import
      </Button>
    </>
  );
}

function BackupCardFrame({description, children, actions}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{description}</p>
        {children}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">{actions}</CardFooter>
    </Card>
  );
}

export function BackupCard() {
  const {userConfig} = useLoadedUserConfig();
  const form = useFormContext();
  const isDirty = useSelector(form.store, state => state.isDirty);
  const [shouldIncludeCredentials, setShouldIncludeCredentials] =
    useState(false);

  const exportBackup = () => {
    const exportedAt = new Date().toISOString();
    const {userConfigBackup, leftOutCredentialCount} = createUserConfigBackup(
      userConfig,
      {shouldIncludeCredentials, exportedAt},
    );
    downloadFile({
      fileName: getUserConfigBackupFileName(exportedAt),
      fileContent: JSON.stringify(userConfigBackup, null, 2),
      contentType: 'application/json',
    });
    toast.success('Settings exported.');
    if (leftOutCredentialCount > 0) {
      toast.warning(toLeftOutCredentialsText(leftOutCredentialCount));
    }
  };

  return (
    <BackupCardFrame
      description={`Save your settings to a file, or load them from one. ${BACKUP_DESCRIPTION}`}
      actions={
        <>
          <Button variant="outline" onClick={exportBackup}>
            <DownloadIcon data-icon="inline-start" />
            Export
          </Button>
          <ImportBackupButton />
        </>
      }
    >
      <SwitchField
        label="Include keys and passwords"
        description="Anyone who has the file can use them."
        checked={shouldIncludeCredentials}
        onCheckedChange={setShouldIncludeCredentials}
      />
      {isDirty && (
        <p className="text-sm text-muted-foreground">
          The file holds your saved settings. Save first to include your
          changes.
        </p>
      )}
    </BackupCardFrame>
  );
}

export function NewBackupCard() {
  return (
    <BackupCardFrame
      description={`Load your settings from a backup file. ${BACKUP_DESCRIPTION}`}
      actions={<ImportBackupButton />}
    >
      <p className="text-sm text-muted-foreground">
        Save to export your settings.
      </p>
    </BackupCardFrame>
  );
}
