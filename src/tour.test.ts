import { describe, expect, it } from 'vitest';
import { TOUR_STEPS, cardTop } from './tour';

const sources = Object.values(
  import.meta.glob<string>('./components/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
).join('\n');

describe('tour steps', () => {
  it('stays short', () => {
    expect(TOUR_STEPS.length).toBeLessThanOrEqual(6);
    for (const step of TOUR_STEPS) expect(step.text.length).toBeLessThan(160);
  });

  it('covers adding a song, its details and, above all, cues, in order', () => {
    expect(TOUR_STEPS.map((s) => s.target)).toEqual([
      'new-song',
      'song-info',
      'time-signature',
      'section',
      'add-cue',
      'cue-settings',
    ]);
  });

  it.each(TOUR_STEPS.map((s) => s.target))('"%s" still exists on a screen', (target) => {
    // Either data-tour="x" or data-tour={idx === 0 ? 'x' : undefined}
    expect(sources).toMatch(new RegExp(`data-tour=("${target}"|\\{[^}]*'${target}'[^}]*\\})`));
  });

  it('button names in the texts match the buttons', () => {
    for (const label of ['+ New song', '+ Add cue', 'Tap tempo', 'Save']) {
      expect(TOUR_STEPS.some((s) => s.text.includes(label))).toBe(true);
      expect(sources).toContain(label);
    }
  });
});

describe('where the card goes', () => {
  const phone = { height: 874, safeTop: 62, safeBottom: 34 };
  const card = 180;

  it('below the element when there is room', () => {
    expect(cardTop({ top: 120, height: 300 }, card, phone)).toBe(438);
  });

  it('above it near the bottom of the screen', () => {
    expect(cardTop({ top: 740, height: 70 }, card, phone)).toBe(740 - 18 - card);
  });

  it('centered when there is no element', () => {
    expect(cardTop(null, card, phone)).toBe((874 - card) / 2);
  });

  it.each([
    { top: 0, height: 874 },
    { top: -400, height: 100 },
    { top: 1200, height: 100 },
    { top: 100, height: 600 },
  ])('always fully on screen, clear of the notch and home bar: %o', (target) => {
    for (const screen of [phone, { height: 568, safeTop: 20, safeBottom: 0 }]) {
      const top = cardTop(target, card, screen);
      expect(top).toBeGreaterThanOrEqual(screen.safeTop);
      expect(top + card).toBeLessThanOrEqual(screen.height - screen.safeBottom);
    }
  });
});
