import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

// The bracket's epic beats (owner 2026-12-02: "an epic bracket animation"): BRACKET! as it
// starts, a win's race up the tree, a round's name across the wall, the champion's own
// film, and none of it under low power. The tree itself is BracketView.test.jsx.
vi.mock('../lib/stingers.js', () => ({ playStinger: vi.fn(), playTones: vi.fn() }));
vi.mock('../components/FinaleFilm.jsx', () => ({ FinaleFilm: (p) => <div data-testid="film" data-film={p.film?.id} data-head={p.headline} data-kicker={p.kicker} /> }));

import { playTones } from '../lib/stingers.js';
import { setLowPowerPreference } from '../hooks/useLowPower.js';
import { BRACKET_TIMING as T, BracketView, joltFor, lineTimes } from './BracketView.jsx';
import { BRACKET_FILM, FINALE_FILMS, bracketAdvance, bracketView, makeBracket } from '../../../../shared/scoreboard.js';
import { bracketLayout } from '../lib/bracketLayout.js';

const four = (extra = {}) => makeBracket({ id: 1, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'], at: Date.now(), ...extra });
const play = (b, ...taps) => taps.reduce((acc, [m, t]) => bracketAdvance(acc, m, t, Date.now()).bracket, b);
const view = (bracket, extra = {}) => <BracketView bracket={bracket} serverNow={() => Date.now()} night="2026-12-02" {...extra} />;
const root = (c) => c.querySelector('[data-bracket]');
const tick = (ms) => act(async () => { vi.advanceTimersByTime(ms); });

describe('BracketView, epic', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { cleanup(); setLowPowerPreference(false); vi.useRealTimers(); });

  it('a bracket starting opens on BRACKET! with the round\'s name, a sound when sounds are on, and lets go after introMs', async () => {
    const { container } = render(view(four(), { sounds: true }));
    expect(root(container).dataset.intro).toBe('1');
    expect(container.querySelector('.pj-br__intro .pj-gameon__word').textContent).toBe('Bracket!');
    expect(container.querySelector('.pj-br__stamp').textContent).toBe('SEMI-FINAL');
    expect(playTones).toHaveBeenCalledTimes(1);
    expect(playTones.mock.calls[0][2]).toEqual({ force: true });
    // the tree is already there under it (the plates wait off in their corners)
    expect(container.querySelectorAll('.pj-br__match')).toHaveLength(3);
    expect(container.querySelector('.pj-br__vs')).toBeNull();
    await tick(T.introMs + 20);
    expect(root(container).dataset.intro).toBeUndefined();
    expect(container.querySelector('[data-match="r0m0"] .pj-br__vs')).not.toBeNull();
  });

  it('sounds off: the intro still plays, silent (playTones is told not to force)', () => {
    render(view(four()));
    expect(playTones.mock.calls[0][2]).toEqual({ force: false });
  });

  it('no BRACKET! for a screen that loads later: an older bracket, or one with a match decided', () => {
    const old = render(view(four({ at: Date.now() - T.introFreshMs - 1000 })));
    expect(old.container.querySelector('.pj-br__intro')).toBeNull();
    expect(root(old.container).dataset.intro).toBeUndefined();
    old.unmount();
    const { container } = render(view(play(four(), ['r0m0', 'blue'])));
    expect(container.querySelector('.pj-br__intro')).toBeNull();
    expect(playTones).not.toHaveBeenCalled();
  });

  it('a two-team bracket opens on BRACKET! with FINAL', () => {
    const { container } = render(view(makeBracket({ id: 4, club: 'tnt', teams: ['blue', 'red'], at: Date.now() })));
    expect(container.querySelector('.pj-br__stamp').textContent).toBe('FINAL');
  });

  it('a win seen live: the loser cracks, the winner flashes, a light races its line with a trail, the plate rides, sparks fly', async () => {
    const { container, rerender } = render(view(four({ at: Date.now() - 60000 }), { sounds: true }));
    expect(container.querySelector('.pj-br__light, .pj-br__trail, .pj-br__burst, .pj-br__crack, .pj-br__flash')).toBeNull();
    rerender(view(play(four({ at: Date.now() - 60000 }), ['r0m0', 'blue']), { sounds: true }));
    expect(container.querySelectorAll('.pj-br__light')).toHaveLength(1);
    expect(container.querySelectorAll('.pj-br__trail')).toHaveLength(1);
    expect(container.querySelector('[data-match="r0m0"] .pj-br__row[data-state="lost"] .pj-br__crack')).not.toBeNull();
    expect(container.querySelector('[data-match="r0m0"] .pj-br__row[data-state="won"] .pj-br__flash')).not.toBeNull();
    expect(container.querySelector('[data-match="r1m0"] .pj-br__row[data-team="blue"]').dataset.riding).toBe('1');
    // off the decided match, and off the slot the winner lands in
    expect(container.querySelectorAll('.pj-br__burst')).toHaveLength(2);
    expect(playTones).toHaveBeenCalledTimes(1);
    expect(playTones.mock.calls[0][2]).toEqual({ force: true });
    // the same round goes on: no round name
    await tick(T.revealDelayMs + 100);
    expect(root(container).dataset.reveal).toBeUndefined();
  });

  it('a screen that loads with matches decided shows them at rest: cracked and dim, no light, no sparks', () => {
    const { container } = render(view(play(four(), ['r0m0', 'blue'])));
    expect(container.querySelector('[data-match="r0m0"] .pj-br__row[data-state="lost"] .pj-br__crack')).not.toBeNull();
    expect(container.querySelector('.pj-br__light, .pj-br__trail, .pj-br__burst, .pj-br__flash')).toBeNull();
  });

  it('the last semi-final: FINAL takes the wall with both finalists after the race, with its own sound, then leaves', async () => {
    const one = play(four({ at: Date.now() - 60000 }), ['r0m0', 'blue']);
    const { container, rerender } = render(view(one, { sounds: true }));
    rerender(view(play(one, ['r0m1', 'red']), { sounds: true }));
    expect(root(container).dataset.reveal).toBeUndefined();
    expect(playTones).toHaveBeenCalledTimes(1);
    await tick(T.revealDelayMs + 20);
    expect(root(container).dataset.reveal).toBe('final');
    expect(container.querySelector('.pj-br__word').textContent).toBe('FINAL');
    expect([...container.querySelectorAll('.pj-br__side')].map((e) => e.textContent)).toEqual(['BLUE', 'RED']);
    expect(playTones).toHaveBeenCalledTimes(2);
    await tick(T.revealFinalMs + 20);
    expect(root(container).dataset.reveal).toBeUndefined();
    expect(root(container).dataset.current).toBe('r1m0');
  });

  it('a round name is dropped by an undo in between, and never shown on load', async () => {
    const one = play(four({ at: Date.now() - 60000 }), ['r0m0', 'blue']);
    const { container, rerender } = render(view(one));
    rerender(view(play(one, ['r0m1', 'red'])));
    rerender(view(one));
    await tick(T.revealDelayMs + T.revealFinalMs);
    expect(root(container).dataset.reveal).toBeUndefined();
    cleanup();
    const loaded = render(view(play(one, ['r0m1', 'red'])));
    await tick(T.revealDelayMs + 100);
    expect(root(loaded.container).dataset.reveal).toBeUndefined();
  });

  it('with a third-place match: THIRD PLACE takes the wall after the semi-finals, FINAL after it', async () => {
    const semis = play(four({ at: Date.now() - 60000, third: true }), ['r0m0', 'blue']);
    const { container, rerender } = render(view(semis));
    const both = play(semis, ['r0m1', 'red']);
    rerender(view(both));
    await tick(T.revealDelayMs + 20);
    expect(root(container).dataset.reveal).toBe('third');
    expect(container.querySelector('.pj-br__word').textContent).toBe('THIRD PLACE');
    expect([...container.querySelectorAll('.pj-br__side')].map((e) => e.textContent)).toEqual(['GREEN', 'YELLOW']);
    await tick(T.revealMs + 20);
    expect(root(container).dataset.reveal).toBeUndefined();
    rerender(view(play(both, ['third', 'green'])));
    await tick(T.revealDelayMs + 20);
    expect(root(container).dataset.reveal).toBe('final');
  });

  it('eight teams: SEMI-FINAL takes the wall after the last quarter-final, without plates', async () => {
    const eight = makeBracket({ id: 8, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green', 'boys', 'girls', 'leaders', 'kids'], at: Date.now() - 60000 });
    const ids = bracketView(eight).rounds[0].matches;
    const three = play(eight, ...ids.slice(0, 3).map((m) => [m.id, m.a]));
    const { container, rerender } = render(view(three));
    rerender(view(play(three, [ids[3].id, ids[3].a])));
    await tick(T.revealDelayMs + 20);
    expect(root(container).dataset.reveal).toBe('round');
    expect(container.querySelector('.pj-br__word').textContent).toBe('SEMI-FINAL');
    expect(container.querySelector('.pj-br__side')).toBeNull();
  });

  it('the champion plays the bracket\'s OWN film with "<TEAM> CHAMPIONS!"; the nightly winner films are untouched', async () => {
    expect(FINALE_FILMS.map((f) => f.id)).not.toContain(BRACKET_FILM.id);
    expect(BRACKET_FILM).toMatchObject({ id: 'champion' });
    expect(BRACKET_FILM.head).toBeLessThan(BRACKET_FILM.scores);
    const semis = play(four({ at: Date.now() - 60000 }), ['r0m0', 'blue'], ['r0m1', 'red']);
    const { container, queryByTestId, rerender } = render(view(semis, { sounds: true }));
    rerender(view(play(semis, ['r1m0', 'blue']), { sounds: true }));
    // the final's hit: a big burst off the final, no light (nothing is next)
    expect(container.querySelectorAll('.pj-br__burst')).toHaveLength(1);
    expect(container.querySelector('.pj-br__light')).toBeNull();
    expect(container.querySelector('.pj-br__wallflash')).not.toBeNull();
    await tick(T.championDelayMs + 50);
    expect(queryByTestId('film').dataset.film).toBe('champion');
    expect(queryByTestId('film').dataset.head).toBe('BLUE\nCHAMPIONS!');
  });

  it('low power: no BRACKET!, no race, no round name, no rays; the same finished tree', async () => {
    setLowPowerPreference(true);
    const { container, rerender } = render(view(four(), { sounds: true }));
    expect(container.querySelector('.pj-br__intro')).toBeNull();
    expect(root(container).dataset.intro).toBeUndefined();
    const semis = play(four(), ['r0m0', 'blue'], ['r0m1', 'red']);
    rerender(view(semis, { sounds: true }));
    expect(container.querySelector('.pj-br__light, .pj-br__trail, .pj-br__burst, .pj-br__flash, .pj-br__wallflash')).toBeNull();
    await tick(T.revealDelayMs + 100);
    expect(root(container).dataset.reveal).toBeUndefined();
    expect(container.querySelector('.pj-br__reveal')).toBeNull();
    expect(playTones).not.toHaveBeenCalled();
    expect(container.querySelector('[data-match="r1m0"]').dataset.current).toBe('1');
    cleanup();
    const old = { ...play(semis, ['r1m0', 'blue']), at: Date.now() - 10 * 60 * 1000 };
    const crowned = render(view(old));
    expect(crowned.container.querySelector('.pj-br__crown').textContent).toBe('Champion');
    expect(crowned.container.querySelector('.pj-br__glory, .pj-br__burst')).toBeNull();
  });

  it('every jolt ends at rest, and a racing light keeps pace with its line', () => {
    for (const a of [0.6, 1.3, 2.6]) {
      const j = joltFor(a);
      expect(j.x.at(-1)).toBe('0.000vw');
      expect(j.y.at(-1)).toBe('0.000vw');
      expect(j.x[1]).toBe(`${(-a).toFixed(3)}vw`);
    }
    expect(lineTimes([[0, 0], [10, 0], [10, 10], [30, 10]])).toEqual([0, 0.25, 0.5, 1]);
    const l = bracketLayout(bracketView(four())).lines[0];
    expect(l.pts).toHaveLength(4);
    expect(l.d).toBe(`M ${l.pts[0][0]} ${l.pts[0][1]} H ${l.pts[1][0]} V ${l.pts[2][1]} H ${l.pts[3][0]}`);
    const times = lineTimes(l.pts);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBe(1);
  });
});
