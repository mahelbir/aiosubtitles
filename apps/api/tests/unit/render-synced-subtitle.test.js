import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {
  SUBTITLE_SYNC_NOTICE_TEXT,
  renderSyncedSubtitleFile,
} from '../../src/lib/subtitle-sync/render-synced-subtitle.js';
import {SubtitleSyncVerdict} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';

const UNSYNCED_MAP = {
  syncVerdict: SubtitleSyncVerdict.UNSYNCED,
  timingMap: null,
};

const SHIFT_MAP = {
  syncVerdict: SubtitleSyncVerdict.SYNCED,
  timingMap: {
    kind: TimingMapKind.SHIFT,
    rate: 1,
    pieces: [{startMs: 0, shiftMs: 1500}],
  },
};

const SRT_TEXT = '1\n00:00:05,000 --> 00:00:07,000\nMerhaba dünya.\n';

const NOTICE_EVENT = `Dialogue: 0,0:00:00.00,0:00:04.00,Default,,0,0,0,,${SUBTITLE_SYNC_NOTICE_TEXT}`;

function renderAss(assText, syncMap = UNSYNCED_MAP) {
  return renderSyncedSubtitleFile({
    parsedSubtitle: parseSubtitleText({text: assText}),
    fileExtension: SubtitleFileExtension.ASS,
    syncMap,
  });
}

describe('renderSyncedSubtitleFile', () => {
  it('puts the notice first in an SRT file for an unsynced map', () => {
    expect(
      renderSyncedSubtitleFile({
        parsedSubtitle: parseSubtitleText({text: SRT_TEXT}),
        fileExtension: SubtitleFileExtension.SRT,
        syncMap: UNSYNCED_MAP,
      }),
    ).toBe(
      `1\n00:00:00,000 --> 00:00:04,000\n${SUBTITLE_SYNC_NOTICE_TEXT}\n\n2\n00:00:05,000 --> 00:00:07,000\nMerhaba dünya.\n`,
    );
  });

  it('re-times an SRT file for a synced map', () => {
    expect(
      renderSyncedSubtitleFile({
        parsedSubtitle: parseSubtitleText({text: SRT_TEXT}),
        fileExtension: SubtitleFileExtension.SRT,
        syncMap: SHIFT_MAP,
      }),
    ).toBe('1\n00:00:06,500 --> 00:00:08,500\nMerhaba dünya.\n');
  });

  it('keeps CRLF line ends and names the default style when no style line exists', () => {
    const assText = [
      '[Script Info]',
      'ScriptType: v4.00+',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,,Merhaba.',
      '',
    ].join('\r\n');

    expect(renderAss(assText)).toBe(
      assText.replace(
        'Effect, Text\r\n',
        `Effect, Text\r\n${NOTICE_EVENT}\r\n`,
      ),
    );
  });

  it('adds an event format line when the events section has none', () => {
    const assText = [
      '[Script Info]',
      'ScriptType: v4.00+',
      '',
      '[Events]',
      'Dialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,,Merhaba.',
      '',
    ].join('\n');

    expect(renderAss(assText)).toBe(
      assText.replace(
        '[Events]\n',
        `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${NOTICE_EVENT}\n`,
      ),
    );
  });

  it('follows the field order of an SSA event format', () => {
    const assText = [
      '[Script Info]',
      'ScriptType: v4.00',
      '',
      '[V4 Styles]',
      'Style: Sub,Arial,20,16777215,65535,65535,-2147483640,0,0,1,2,2,2,30,30,10,0,0',
      '',
      '[Events]',
      'Format: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: Marked=0,0:00:05.00,0:00:07.00,Sub,,0000,0000,0000,,Merhaba.',
      '',
    ].join('\n');

    expect(renderAss(assText)).toContain(
      `Effect, Text\nDialogue: Marked=0,0:00:00.00,0:00:04.00,Sub,,0,0,0,,${SUBTITLE_SYNC_NOTICE_TEXT}\nDialogue: Marked=0,0:00:05.00`,
    );
  });

  it('adds an event format line when the events section ends before one', () => {
    const assText = [
      '[Script Info]',
      'ScriptType: v4.00+',
      '',
      '[Events]',
      '[Fonts]',
      'fontname: Fixture.ttf',
      'Format: Name, Fontname',
      '',
    ].join('\n');

    expect(renderAss(assText)).toBe(
      assText.replace(
        '[Events]\n',
        `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${NOTICE_EVENT}\n`,
      ),
    );
  });

  it('adds an events section to a styled file that has none', () => {
    const assText = '[Script Info]\nScriptType: v4.00+\n';

    expect(renderAss(assText)).toBe(
      `${assText}\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${NOTICE_EVENT}\n`,
    );
  });

  it('serves an SRT source as ASS with the notice as its first event', () => {
    const rendered = renderSyncedSubtitleFile({
      parsedSubtitle: parseSubtitleText({text: SRT_TEXT}),
      fileExtension: SubtitleFileExtension.ASS,
      syncMap: UNSYNCED_MAP,
    });

    expect(rendered).toContain(
      `${NOTICE_EVENT}\nDialogue: 0,0:00:05.00,0:00:07.00,Default,,0,0,0,,Merhaba dünya.`,
    );
  });
});
