import {isAbsolute} from 'node:path';
import {parseArgs} from 'node:util';
import {runExportDisagreements} from './commands/export-disagreements.js';
import {runExportNames} from './commands/export-names.js';
import {runInspect} from './commands/inspect.js';
import {runMoviehashReportCommand} from './commands/moviehash-report.js';
import {runParserTestCommand} from './commands/parser-test.js';
import {runScoreTablesCommand} from './commands/score-tables.js';
import {runSyncBakeoffCommand} from './commands/sync-bakeoff.js';
import {runSyncHelperTiersCommand} from './commands/sync-helper-tiers.js';
import {runSyncVerdictsCommand} from './commands/sync-verdicts.js';
import {SYNC_ENGINE_OPTIONS} from './constants/sync-engine-options.js';

const GLOBAL_OPTIONS = {atlas: {type: 'string'}};
const SENTENCE_END_PATTERN = /[.!?]?$/;
const REPORT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STRING_OPTION = {type: 'string'};

const ABSOLUTE_PATH_CHECK = {
  isValid: isAbsolute,
  problem: 'must be an absolute path',
};

const OPTION_CHECKS = {
  'names-output': ABSOLUTE_PATH_CHECK,
  'guessit-output': ABSOLUTE_PATH_CHECK,
  'pending-output': ABSOLUTE_PATH_CHECK,
  'parser-labels': ABSOLUTE_PATH_CHECK,
  enrichment: ABSOLUTE_PATH_CHECK,
  'alass-binary': ABSOLUTE_PATH_CHECK,
  'lapse-binary': ABSOLUTE_PATH_CHECK,
  'helper-dataset': ABSOLUTE_PATH_CHECK,
  'report-date': {
    isValid: optionValue => REPORT_DATE_PATTERN.test(optionValue),
    problem: 'must be YYYY-MM-DD',
  },
  engine: {
    isValid: optionValue =>
      SYNC_ENGINE_OPTIONS.some(({value}) => value === optionValue),
    problem: `must be one of ${SYNC_ENGINE_OPTIONS.map(({value}) => value).join(', ')}`,
  },
};

const SYNC_COMMAND_OPTIONS = {
  engine: STRING_OPTION,
  'report-date': STRING_OPTION,
};

const SYNC_BINARY_OPTIONS = {
  'alass-binary': STRING_OPTION,
  'lapse-binary': STRING_OPTION,
};

const readEngineBinaryOptionNames = commandOptions => {
  const binaryOption = SYNC_ENGINE_OPTIONS.find(
    ({value}) => value === commandOptions.engine,
  )?.binaryOption;
  return binaryOption ? [binaryOption] : [];
};

export const EVAL_COMMANDS = {
  inspect: {options: {}, run: runInspect},
  'export-names': {
    options: {'names-output': STRING_OPTION},
    run: runExportNames,
  },
  'export-disagreements': {
    options: {
      'guessit-output': STRING_OPTION,
      'pending-output': STRING_OPTION,
    },
    run: runExportDisagreements,
  },
  'parser-test': {
    options: {
      'parser-labels': STRING_OPTION,
      'guessit-output': STRING_OPTION,
      'report-date': STRING_OPTION,
    },
    run: runParserTestCommand,
  },
  'score-tables': {
    options: {'report-date': STRING_OPTION},
    run: runScoreTablesCommand,
  },
  'moviehash-report': {
    options: {enrichment: STRING_OPTION, 'report-date': STRING_OPTION},
    run: runMoviehashReportCommand,
  },
  'sync-bakeoff': {
    options: SYNC_COMMAND_OPTIONS,
    optionalOptions: SYNC_BINARY_OPTIONS,
    readRequiredOptionNames: readEngineBinaryOptionNames,
    run: runSyncBakeoffCommand,
  },
  'sync-verdicts': {
    options: SYNC_COMMAND_OPTIONS,
    optionalOptions: SYNC_BINARY_OPTIONS,
    readRequiredOptionNames: readEngineBinaryOptionNames,
    run: runSyncVerdictsCommand,
  },
  'sync-helper-tiers': {
    options: {...SYNC_COMMAND_OPTIONS, 'helper-dataset': STRING_OPTION},
    optionalOptions: SYNC_BINARY_OPTIONS,
    readRequiredOptionNames: readEngineBinaryOptionNames,
    run: runSyncHelperTiersCommand,
  },
};

export class EvalUsageError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'EvalUsageError';
  }
}

const parseCommandArgs = (commandArgs, commandOptions) => {
  try {
    return parseArgs({
      args: commandArgs,
      options: {...GLOBAL_OPTIONS, ...commandOptions},
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error) {
    throw new EvalUsageError(error.message.replace(SENTENCE_END_PATTERN, '.'), {
      cause: error,
    });
  }
};

const assertOptionValue = (optionName, optionValue) => {
  const {isValid, problem} = OPTION_CHECKS[optionName];
  if (!isValid(optionValue)) {
    throw new EvalUsageError(`--${optionName} ${problem}.`);
  }
};

const assertCommandOptions = (optionNames, commandOptions) => {
  for (const optionName of optionNames) {
    const optionValue = commandOptions[optionName];
    if (optionValue === undefined) {
      throw new EvalUsageError(`--${optionName} is required.`);
    }
    assertOptionValue(optionName, optionValue);
  }
};

const assertOptionalOptions = (optionNames, commandOptions) => {
  for (const optionName of optionNames) {
    if (commandOptions[optionName] !== undefined) {
      assertOptionValue(optionName, commandOptions[optionName]);
    }
  }
};

export const parseEvalArgs = argv => {
  const [command, ...commandArgs] = argv;
  if (!Object.hasOwn(EVAL_COMMANDS, command ?? '')) {
    throw new EvalUsageError(
      `The first argument must be a command: ${Object.keys(EVAL_COMMANDS).join(', ')}.`,
    );
  }
  const {
    options,
    optionalOptions = {},
    readRequiredOptionNames = () => [],
  } = EVAL_COMMANDS[command];
  const {atlas: atlasRoot, ...commandOptions} = parseCommandArgs(commandArgs, {
    ...options,
    ...optionalOptions,
  });
  if (atlasRoot === undefined) {
    throw new EvalUsageError('--atlas is required.');
  }
  if (!isAbsolute(atlasRoot)) {
    throw new EvalUsageError('--atlas must be an absolute path.');
  }
  assertCommandOptions(Object.keys(options), commandOptions);
  assertCommandOptions(readRequiredOptionNames(commandOptions), commandOptions);
  assertOptionalOptions(Object.keys(optionalOptions), commandOptions);
  return {command, atlasRoot, commandOptions};
};
