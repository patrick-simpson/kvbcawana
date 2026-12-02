import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

vi.mock('../lib/stingers.js', () => ({ playStinger: vi.fn(), playTones: vi.fn() }));

import { FILM_WAIT_MS, FinaleFilm, filmSrc } from './FinaleFilm.jsx';
import { ScoreFinale } from './ScoreFinale.jsx';
import { BRACKET_FILM, FINALE_FILMS, finaleFilmFor } from '../../../../shared/scoreboard.js';

// The game bracket's champion (owner 2026-12-02): its OWN film (video/score-finale/finale.py
// `champion`), coloured live like the winner films, with "<TEAM>" over "CHAMPIONS!".

const ONE = { blue: 0, red: 1, yellow: 0, green: 0, boys: 0, girls: 0, leaders: 0, kids: 0 };
const NIGHT = '2026-12-02';
const champ = (extra = {}) => (
  <FinaleFilm club="tnt" teams={['red']} scores={ONE} night={NIGHT} still={false} film={BRACKET_FILM} headline={'RED\nCHAMPIONS!'} kicker="T&T bracket · Champions" hideScores {...extra} />
);

describe('the bracket champion film', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  });
  afterEach(() => { vi.useRealTimers(); });

  it('plays the bracket\'s film whatever the night, painted for the champion, and says the words on two lines', () => {
    const { container } = render(champ());
    const film = container.querySelector('.pj-film');
    expect(film.dataset.film).toBe('champion');
    expect(finaleFilmFor(NIGHT).id).not.toBe('champion');
    expect(container.querySelector('video').getAttribute('src')).toBe(filmSrc('champion'));
    expect(film.getAttribute('aria-label')).toBe('T&T final: RED CHAMPIONS!');
    // the words land at the film's own big moment
    const video = container.querySelector('video');
    act(() => { video.dispatchEvent(new Event('playing')); });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: BRACKET_FILM.head + 0.1 });
    act(() => { video.dispatchEvent(new Event('timeupdate')); });
    const head = container.querySelector('.pj-film__head');
    expect(head.dataset.lines).toBe('2');
    expect(head.querySelectorAll('br')).toHaveLength(1);
    expect(head.textContent).toBe('REDCHAMPIONS!');
    expect(container.querySelector('.pj-film__kick').textContent).toBe('T&T bracket · Champions');
    expect(container.querySelector('.pj-film__row')).toBeNull();
  });

  it('a winner film keeps its one line', () => {
    const { container } = render(<FinaleFilm club="tnt" teams={['red']} scores={ONE} night={NIGHT} still={false} />);
    const video = container.querySelector('video');
    act(() => { video.dispatchEvent(new Event('playing')); });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 12 });
    act(() => { video.dispatchEvent(new Event('timeupdate')); });
    const head = container.querySelector('.pj-film__head');
    expect(head.dataset.lines).toBeUndefined();
    expect(head.textContent).toBe('RED WINS!');
  });

  it('a film that cannot play, and low power, give the flat screen the same words', () => {
    const { container } = render(champ());
    act(() => { vi.advanceTimersByTime(FILM_WAIT_MS + 100); });
    const flat = container.querySelector('.pj-finale');
    expect(flat.getAttribute('aria-label')).toBe('T&T final: RED CHAMPIONS!');
    expect(flat.querySelector('.pj-finale__head').dataset.lines).toBe('2');
    expect(flat.querySelector('.pj-finale__head').textContent).toBe('REDCHAMPIONS!');
    const still = render(champ({ still: true }));
    expect(still.container.querySelector('video')).toBeNull();
    expect(still.container.querySelector('.pj-finale__head').textContent).toBe('REDCHAMPIONS!');
  });

  it('the flat screen alone still says WINS! with no headline', () => {
    const { container } = render(<ScoreFinale club="tnt" teams={['red']} scores={ONE} still />);
    expect(container.querySelector('.pj-finale__head').textContent).toBe('RED WINS!');
    expect(container.querySelector('.pj-finale__head').dataset.lines).toBeUndefined();
  });

  it('Backwards Night: the reversed film, the words spelled backwards', async () => {
    const { BackwardsContext } = await import('../../hooks/useBackwards.js');
    const { container } = render(<BackwardsContext.Provider value>{champ()}</BackwardsContext.Provider>);
    expect(container.querySelector('video').getAttribute('src')).toBe(filmSrc('champion-reverse'));
    expect(container.querySelector('.pj-film').getAttribute('aria-label')).toMatch(/!SNOIPMAHC DER/);
  });

  it('the film and its reversed copy are committed beside the winner films, and it is not one of the nightly ones', () => {
    expect(FINALE_FILMS.map((f) => f.id)).toEqual(['trophy', 'stadium', 'takeover']);
    for (const id of ['champion', 'champion-reverse']) {
      const file = path.resolve(process.cwd(), `public/finale/${id}.mp4`);
      expect(existsSync(file), `${id}.mp4`).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(1000 * 1000);
      expect(statSync(file).size).toBeLessThanOrEqual(12 * 1000 * 1000);
    }
  });
});
