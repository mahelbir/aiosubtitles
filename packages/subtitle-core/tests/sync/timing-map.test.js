import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {
  IDENTITY_TIMING_MAP,
  SUBTITLE_SYNC_RATES,
  applyTimingMap,
  applyTimingMapToAssText,
  toTimingMap,
} from '../../src/sync/timing-map.js';

const shiftMap = shiftMs => ({
  kind: TimingMapKind.SHIFT,
  rate: 1,
  pieces: [{startMs: 0, shiftMs}],
});

const MINUTE_MS = 60_000;

describe('applyTimingMap', () => {
  it('moves a cue by the shift of a shift map', () => {
    expect(
      applyTimingMap(
        [{startMs: 1000, endMs: 2000, text: 'Hello'}],
        shiftMap(500),
      ),
    ).toEqual([{startMs: 1500, endMs: 2500, text: 'Hello'}]);
  });

  it('scales a cue by the rate of a ratio map', () => {
    const rate = 25 / 23.976;
    expect(
      applyTimingMap([{startMs: 60_000, endMs: 62_000, text: 'Hello'}], {
        kind: TimingMapKind.RATIO,
        rate,
        pieces: [{startMs: 0, shiftMs: 100}],
      }),
    ).toEqual([
      {
        startMs: Math.round(60_000 * rate + 100),
        endMs: Math.round(62_000 * rate + 100),
        text: 'Hello',
      },
    ]);
  });

  it('moves each cue by the shift of the last piece starting at or before it', () => {
    const timingMap = {
      kind: TimingMapKind.PIECES,
      rate: 1,
      pieces: [
        {startMs: 0, shiftMs: 300},
        {startMs: 30 * MINUTE_MS, shiftMs: -4000},
      ],
    };
    expect(
      applyTimingMap(
        [
          {startMs: 10_000, endMs: 11_000, text: 'Early'},
          {startMs: 70 * MINUTE_MS, endMs: 70 * MINUTE_MS + 1000, text: 'Late'},
        ],
        timingMap,
      ),
    ).toEqual([
      {startMs: 10_300, endMs: 11_300, text: 'Early'},
      {
        startMs: 70 * MINUTE_MS - 4000,
        endMs: 70 * MINUTE_MS - 3000,
        text: 'Late',
      },
    ]);
  });

  it('clamps a cue moved before zero and drops one that ends there', () => {
    expect(
      applyTimingMap(
        [
          {startMs: 100, endMs: 900, text: 'Gone'},
          {startMs: 800, endMs: 1300, text: 'Kept'},
        ],
        shiftMap(-1000),
      ),
    ).toEqual([{startMs: 0, endMs: 300, text: 'Kept'}]);
  });

  it('keeps the cues of the identity map', () => {
    const cues = [{startMs: 1000, endMs: 2000, text: 'Hello'}];
    expect(applyTimingMap(cues, IDENTITY_TIMING_MAP)).toEqual(cues);
  });

  it('lists the frame-rate factors a sync tries', () => {
    expect(SUBTITLE_SYNC_RATES).toEqual([
      1,
      24 / 23.976,
      23.976 / 24,
      25 / 24,
      24 / 25,
      25 / 23.976,
      23.976 / 25,
    ]);
  });
});

describe('toTimingMap', () => {
  it('rounds the shifts and starts the first piece at 0', () => {
    expect(
      toTimingMap({rate: 1, pieces: [{startMs: 1200, shiftMs: 499.6}]}),
    ).toEqual(shiftMap(500));
  });

  it('merges adjacent pieces whose rounded shifts match', () => {
    expect(
      toTimingMap({
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 300.4},
          {startMs: 60_000, shiftMs: 299.8},
        ],
      }),
    ).toEqual(shiftMap(300));
  });

  it('lets the later of two pieces sharing a start win, then merges again', () => {
    expect(
      toTimingMap({
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 0},
          {startMs: 5000, shiftMs: -4000},
          {startMs: 5000, shiftMs: 0},
        ],
      }),
    ).toEqual(IDENTITY_TIMING_MAP);
    expect(
      toTimingMap({
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 0},
          {startMs: 5000, shiftMs: -4000},
          {startMs: 5000, shiftMs: -3000},
          {startMs: 9000, shiftMs: -3000},
        ],
      }),
    ).toEqual({
      kind: TimingMapKind.PIECES,
      rate: 1,
      pieces: [
        {startMs: 0, shiftMs: 0},
        {startMs: 5000, shiftMs: -3000},
      ],
    });
  });

  it('names one piece with another rate a ratio', () => {
    expect(
      toTimingMap({rate: 25 / 24, pieces: [{startMs: 0, shiftMs: 0}]}),
    ).toEqual({
      kind: TimingMapKind.RATIO,
      rate: 25 / 24,
      pieces: [{startMs: 0, shiftMs: 0}],
    });
  });
});

describe('applyTimingMapToAssText', () => {
  const assText = [
    '[Script Info]',
    'ScriptType: v4.00+',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize',
    'Style: Default,Arial,72',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Comment: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,A note, kept',
    'Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Hello, there{\\i0}',
    'Dialogue: 0,0:00:00.20,0:00:00.40,Default,,0,0,0,,Gone',
    '',
  ].join('\r\n');

  it('rewrites only the times of dialogue lines', () => {
    expect(applyTimingMapToAssText(assText, shiftMap(-500))).toBe(
      [
        '[Script Info]',
        'ScriptType: v4.00+',
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize',
        'Style: Default,Arial,72',
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        'Comment: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,A note, kept',
        'Dialogue: 0,0:00:00.50,0:00:02.00,Default,,0,0,0,,{\\i1}Hello, there{\\i0}',
        '',
      ].join('\r\n'),
    );
  });

  it('follows the field order of the format line', () => {
    const reordered = [
      '[Events]',
      'Format: Start, End, Text',
      'Dialogue: 0:01:00.00,0:01:01.25,Hello',
    ].join('\n');
    expect(applyTimingMapToAssText(reordered, shiftMap(61_000))).toBe(
      [
        '[Events]',
        'Format: Start, End, Text',
        'Dialogue: 0:02:01.00,0:02:02.25,Hello',
      ].join('\n'),
    );
  });

  it('keeps a dialogue line whose times it cannot read', () => {
    const unreadable = [
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,soon,later,Default,,0,0,0,,Hello',
    ].join('\n');
    expect(applyTimingMapToAssText(unreadable, shiftMap(500))).toBe(unreadable);
  });

  it('keeps a dialogue line the parser refuses', () => {
    const malformed = [
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:01.00,0:00:02.00,Default',
    ].join('\n');
    expect(applyTimingMapToAssText(malformed, shiftMap(500))).toBe(malformed);
  });

  it('keeps the text of the identity map', () => {
    expect(applyTimingMapToAssText(assText, IDENTITY_TIMING_MAP)).toBe(assText);
  });
});
