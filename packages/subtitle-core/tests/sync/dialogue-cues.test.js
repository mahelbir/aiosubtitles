import {describe, expect, it} from 'vitest';
import {selectDialogueCues} from '../../src/sync/dialogue-cues.js';
import {cueOf} from '../helpers/sync-cues.js';

const kept = cues => cues.map(cue => cue.text);

describe('selectDialogueCues', () => {
  it('with text drops ♪, bracket/paren-only, <3 letters, <200 ms, >15000 ms', () => {
    const cues = [
      cueOf(0, 2000, {text: 'Nereye gidiyorsun?'}),
      cueOf(0, 2000, {text: '♪ Bir şarkı sözü'}),
      cueOf(0, 2000, {text: '[kapı çarpar]'}),
      cueOf(0, 2000, {text: '(güler)\n<i>[iç çeker]</i>'}),
      cueOf(0, 2000, {text: '(güler) Peki ya sen?'}),
      cueOf(0, 2000, {text: '<i>Ah</i>'}),
      cueOf(0, 2000, {text: 'Çiğ'}),
      cueOf(0, 2000, {text: '42!'}),
      cueOf(0, 199, {text: 'Çok kısa satır'}),
      cueOf(0, 200, {text: 'Sınırda kısa satır'}),
      cueOf(0, 15000, {text: 'Sınırda uzun satır'}),
      cueOf(0, 15001, {text: 'Çok uzun satır'}),
    ];
    expect(kept(selectDialogueCues(cues, {hasText: true}))).toEqual([
      'Nereye gidiyorsun?',
      '(güler) Peki ya sen?',
      'Çiğ',
      'Sınırda kısa satır',
      'Sınırda uzun satır',
    ]);
  });

  it('without text keeps 200..15000 ms only', () => {
    const cues = [
      cueOf(0, 199, {text: ''}),
      cueOf(1000, 1200, {text: ''}),
      cueOf(2000, 4000, {text: '♪'}),
      cueOf(5000, 21000, {text: ''}),
      cueOf(30000, 45000, {text: ''}),
      cueOf(50000, 65001, {text: ''}),
    ];
    expect(selectDialogueCues(cues, {hasText: false})).toEqual([
      cues[1],
      cues[2],
      cues[4],
    ]);
  });

  it('keeps the cue objects', () => {
    const cue = cueOf(0, 2000);
    expect(selectDialogueCues([cue], {hasText: true})[0]).toBe(cue);
  });
});
