'use client';

import {useId, useState} from 'react';
import {flushSync} from 'react-dom';
import {useSelector} from '@tanstack/react-form';
import {pick} from 'es-toolkit';
import {LogInIcon} from 'lucide-react';
import {useQueryState} from 'nuqs';
import {ADDON_DESCRIPTION, ADDON_NAME} from '@repo/shared/constants/app.js';
import {
  IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
  SHOULD_KEEP_ASS_STYLING_DEFAULT,
  SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
  SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
} from '@repo/shared/constants/user-config.js';
import {readSubtitleNotePlacements} from '@repo/shared/lib/subtitle-note-placement.js';
import {withQuery} from '@repo/shared/lib/url-query.js';
import {
  newUserConfigSchema,
  updateUserConfigSchema,
} from '@repo/shared/schemas/user-config.js';
import {LinkButton} from '@/components/common/link-button';
import {Form} from '@/components/form/form';
import {UnsavedChangesGuard} from '@/components/form/unsaved-changes-guard';
import {SettingsLayout} from '@/components/layout/settings/settings-layout';
import {useTabQuery} from '@/hooks/use-tab-query';
import {useAppForm} from '@/lib/form';
import {formContext} from '@/lib/form-context';
import {useUpdateUserConfig} from '../api';
import {
  CONFIGURE_SECTIONS,
  ConfigureSection,
  SUBTITLE_SOURCE_TAB_URL_KEY,
  findFieldSection,
} from '../config/configure-sections';
import {
  CONFIGURE_PATH,
  SIGN_IN_VIEW,
  useConfigureQuery,
} from '../hooks/use-configure-query';
import {LoadedUserConfigContext} from '../hooks/use-loaded-user-config';
import {StoredCredentialsContext} from '../hooks/use-stored-credentials';
import {useUserConfigSessionToken} from '../hooks/use-user-config-session';
import {toCredentialFormValues} from '../lib/credential-form-values';
import {InstallSection, NewInstallSection} from './install/install-section';
import {LanguagesSection} from './languages-section';
import {ManageSection, NewManageSection} from './manage/manage-section';
import {OptionsSection} from './options-section';
import {PasswordDialog} from './password-dialog';
import {SetPasswordDialog} from './set-password-dialog';
import {SourcesSection} from './sources/sources-section';
import {SyncSection} from './sync-section';

const NEW_USER_CONFIG_VALUES = {
  languageCodes: [null],
  subtitleLanguageLimit: SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
  subtitleSourceSwitchStates: {},
  listImprovementSwitchStates: {},
  subtitleNotePlacements: readSubtitleNotePlacements(),
  shouldKeepAssStyling: SHOULD_KEEP_ASS_STYLING_DEFAULT,
  isSubtitleSyncEnabled: IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
  subtitleSyncLanguageLimit: SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
  subtitleSyncHelperLanguage: SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
  credentials: [],
};

function toFormValues(userConfig) {
  return {
    ...pick(userConfig, [
      'languageCodes',
      'subtitleLanguageLimit',
      'listImprovementSwitchStates',
      'subtitleSourceSwitchStates',
      'subtitleNotePlacements',
      'shouldKeepAssStyling',
      'isSubtitleSyncEnabled',
      'subtitleSyncLanguageLimit',
      'subtitleSyncHelperLanguage',
    ]),
    credentials: userConfig.credentials.map(toCredentialFormValues),
  };
}

function ConfigureFormLayout({
  form,
  formId,
  schema,
  savedText,
  headerActions,
  installSection,
  manageSection,
}) {
  const [activeSection, setActiveSection] = useTabQuery(CONFIGURE_SECTIONS);
  const [, setSubtitleSourceTab] = useQueryState(SUBTITLE_SOURCE_TAB_URL_KEY);
  const isDirty = useSelector(form.store, state => state.isDirty);
  const isSaving = useSelector(form.store, state => state.isSubmitting);

  const revealIssueSection = () => {
    const [issue] = schema.safeParse(form.state.values).error?.issues ?? [];
    const issueSection = issue && findFieldSection(issue.path[0]);
    if (!issueSection) {
      return Boolean(issue);
    }
    const issueCredential =
      issue.path[0] === 'credentials'
        ? form.state.values.credentials[issue.path[1]]
        : undefined;
    flushSync(() => {
      setActiveSection(issueSection.value);
      if (issueCredential) {
        setSubtitleSourceTab(issueCredential.subtitleSource);
      }
    });
    return true;
  };

  return (
    <SettingsLayout
      title={ADDON_NAME}
      description={ADDON_DESCRIPTION}
      headerActions={headerActions}
      sections={CONFIGURE_SECTIONS}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
      isDirty={isDirty}
      isSaving={isSaving}
      formId={formId}
      savedText={savedText}
    >
      <Form
        form={form}
        id={formId}
        aria-label="Subtitle settings"
        hidden={
          CONFIGURE_SECTIONS.find(({value}) => value === activeSection)
            ?.fieldNames.length === 0
        }
        onBeforeSubmit={revealIssueSection}
      >
        <UnsavedChangesGuard />
        {activeSection === ConfigureSection.SOURCES && <SourcesSection />}
        {activeSection === ConfigureSection.LANGUAGES && <LanguagesSection />}
        {activeSection === ConfigureSection.SYNC && <SyncSection />}
        {activeSection === ConfigureSection.OPTIONS && <OptionsSection />}
      </Form>
      {activeSection === ConfigureSection.INSTALL && installSection}
      <formContext.Provider value={form}>
        {activeSection === ConfigureSection.MANAGE && manageSection}
      </formContext.Provider>
    </SettingsLayout>
  );
}

export function NewConfigureForm() {
  const formId = useId();
  const [pendingValues, setPendingValues] = useState(null);
  const [, setConfigureQuery] = useConfigureQuery();
  const [, setActiveSection] = useTabQuery(CONFIGURE_SECTIONS);
  const form = useAppForm({
    defaultValues: NEW_USER_CONFIG_VALUES,
    schema: newUserConfigSchema,
    onSubmit: ({value}) => setPendingValues(value),
  });

  const openCreated = userConfigId => {
    setPendingValues(null);
    setConfigureQuery({userConfigId, view: null});
    setActiveSection(ConfigureSection.INSTALL);
  };

  return (
    <>
      <ConfigureFormLayout
        form={form}
        formId={formId}
        schema={newUserConfigSchema}
        savedText="Not saved yet"
        headerActions={
          <LinkButton
            variant="outline"
            href={withQuery(CONFIGURE_PATH, {view: SIGN_IN_VIEW})}
          >
            <LogInIcon data-icon="inline-start" />
            Open configuration
          </LinkButton>
        }
        installSection={<NewInstallSection />}
        manageSection={<NewManageSection />}
      />
      {pendingValues && (
        <SetPasswordDialog
          values={pendingValues}
          onClose={() => setPendingValues(null)}
          onCreated={openCreated}
        />
      )}
    </>
  );
}

export function LoadedConfigureForm({userConfig}) {
  const {userConfigId} = userConfig;
  const formId = useId();
  const sessionToken = useUserConfigSessionToken(userConfigId);
  const [isRetryPending, setIsRetryPending] = useState(false);
  const [isPasswordDialogDismissed, setIsPasswordDialogDismissed] =
    useState(false);
  const updateMutation = useUpdateUserConfig(userConfigId);
  const form = useAppForm({
    defaultValues: toFormValues(userConfig),
    schema: updateUserConfigSchema,
    mutation: {
      mutateAsync: async values => {
        const saved = await updateMutation.mutateAsync(values);
        if (saved === null) {
          setIsRetryPending(true);
          setIsPasswordDialogDismissed(false);
        }
        return saved;
      },
    },
  });

  const retrySave = () => {
    if (!isRetryPending) {
      return;
    }
    setIsRetryPending(false);
    document.getElementById(formId)?.requestSubmit();
  };

  return (
    <LoadedUserConfigContext
      value={{
        userConfigId,
        userConfig,
        requestPassword: () => setIsPasswordDialogDismissed(false),
      }}
    >
      <StoredCredentialsContext value={userConfig.credentials}>
        <ConfigureFormLayout
          form={form}
          formId={formId}
          schema={updateUserConfigSchema}
          installSection={
            <InstallSection manifestUrl={userConfig.manifestUrl} />
          }
          manageSection={<ManageSection />}
        />
        {!sessionToken && !isPasswordDialogDismissed && (
          <PasswordDialog
            userConfigId={userConfigId}
            onClose={() => {
              setIsPasswordDialogDismissed(true);
              setIsRetryPending(false);
            }}
            onSignedIn={retrySave}
          />
        )}
      </StoredCredentialsContext>
    </LoadedUserConfigContext>
  );
}
