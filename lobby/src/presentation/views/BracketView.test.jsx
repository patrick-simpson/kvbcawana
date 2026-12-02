import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

// The game bracket on the wall (owner 2026-12-02): the tree, the current match lit,
// winners moved along, the champion film, and its honest zero-animation finished state.
vi.mock('../lib/stingers.js', () => ({ playStinger: vi.fn(), playTones: vi.fn() }));
vi.mock('../components/FinaleFilm.jsx', () => ({ FinaleFilm: (p) => <div data-testid="film" data-teams={p.teams.join()} data-kicker={p.kicker} data-hide={String(p.hideScores)} /> }));

import { playTones } from '../lib/stingers.js';
import { setLowPowerPreference } from '../hooks/useLowPower.js';
import { BRACKET_TIMING, BracketView } from './BracketView.jsx';
import { FINALE_MS, bracketAdvance, makeBracket } from '../../../../shared/scoreboard.js';

const four = () => makeBracket({ id: 1, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'], at: Date.now() });
const play = (b, ...taps) => taps.reduce((acc, [m, t]) => bracketAdvance(acc, m, t, Date.now()).bracket, b);
const view = (bracket, extra = {}) => <BracketView bracket={bracket} serverNow={() => Date.now()} night="2026-12-02" {...extra} />;

describe('BracketView', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { cleanup(); setLowPowerPreference(false); vi.useRealTimers(); });

  it('draws the tree: round labels, a plate for each team, the first match lit', () => {
    const { container } = render(view(four()));
    expect([...container.querySelectorAll('.pj-br__round')].map((e) => e.textContent)).toEqual(['SEMI-FINAL', 'FINAL']);
    const m0 = container.querySelector('[data-match="r0m0"]');
    expect([...m0.querySelectorAll('.pj-br__row')].map((r) => r.dataset.team)).toEqual(['blue', 'green']);
    expect(m0.dataset.current).toBe('1');
    expect(container.querySelector('[data-match="r0m1"]').dataset.current).toBeUndefined();
    expect(container.querySelector('.pj-br__now').textContent).toBe('Now: semi-final');
    expect(container.querySelector('[data-bracket="tnt"]').dataset.phase).toBe('tree');
    // the final waits: empty slots, no plates
    expect([...container.querySelectorAll('[data-match="r1m0"] .pj-br__row')].map((r) => r.dataset.state)).toEqual(['empty', 'empty']);
  });

  it('a decided match: the winner is marked, the loser dimmed, the winner sits in the next match and its line is drawn', () => {
    const { container } = render(view(play(four(), ['r0m0', 'green'])));
    expect([...container.querySelectorAll('[data-match="r0m0"] .pj-br__row')].map((r) => r.dataset.state)).toEqual(['lost', 'won']);
    expect(container.querySelector('[data-match="r1m0"] .pj-br__row[data-team="green"]')).not.toBeNull();
    expect(container.querySelector('.pj-br__line[data-line="r0m0"][data-state="won"]')).not.toBeNull();
    expect(container.querySelector('.pj-br__line[data-line="r0m1"][data-state="won"]')).toBeNull();
    expect(container.querySelector('[data-current="1"]').dataset.match).toBe('r0m1');
  });

  it('three teams: the bye plate shows BYE and the top seed waits in the final', () => {
    const b = makeBracket({ id: 2, club: 'tnt', teams: ['blue', 'red', 'yellow'], at: Date.now() });
    const { container } = render(view(b));
    expect(container.querySelector('[data-match="r0m0"] .pj-br__row[data-state="bye"]').textContent).toBe('BYE');
    expect(container.querySelector('[data-match="r1m0"] .pj-br__row[data-team="blue"]')).not.toBeNull();
    expect(container.querySelector('[data-current="1"]').dataset.match).toBe('r0m1');
  });

  it('a third-place match is drawn under the final', () => {
    const b = makeBracket({ id: 3, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'], third: true, at: Date.now() });
    const { container } = render(view(b));
    expect(container.querySelector('[data-match="third"]')).not.toBeNull();
    expect([...container.querySelectorAll('.pj-br__round')].map((e) => e.textContent)).toContain('THIRD PLACE');
  });

  it('a winner seen live calls onAdvance with the line and both boxes, and chimes once when sounds are on', () => {
    const onAdvance = vi.fn();
    const { rerender } = render(view(four(), { onAdvance, sounds: true }));
    expect(onAdvance).not.toHaveBeenCalled();
    rerender(view(play(four(), ['r0m0', 'blue']), { onAdvance, sounds: true }));
    expect(onAdvance).toHaveBeenCalledTimes(1);
    const info = onAdvance.mock.calls[0][0];
    expect(info).toMatchObject({ match: 'r0m0', team: 'blue', round: 0, label: 'SEMI-FINAL', line: 'r0m0' });
    expect(info.from.id).toBe('r0m0');
    expect(info.to.id).toBe('r1m0');
    expect(playTones).toHaveBeenCalled();
    // an undo is no advance
    onAdvance.mockClear();
    rerender(view(four(), { onAdvance, sounds: true }));
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('a screen that loads with winners already in calls no onAdvance', () => {
    const onAdvance = vi.fn();
    render(view(play(four(), ['r0m0', 'blue'], ['r0m1', 'red']), { onAdvance }));
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('the champion: the line lands, then the existing winner film plays with the champion, then the tree is crowned', async () => {
    const onChampion = vi.fn();
    const onPhase = vi.fn();
    const semis = play(four(), ['r0m0', 'blue'], ['r0m1', 'red']);
    const { container, queryByTestId, rerender } = render(view(semis, { onChampion, onPhase }));
    rerender(view(play(semis, ['r1m0', 'red']), { onChampion, onPhase }));
    expect(container.querySelector('[data-bracket]').dataset.phase).toBe('champion');
    expect(container.querySelector('.pj-br__now').textContent).toBe('RED wins the bracket');
    expect(queryByTestId('film')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(BRACKET_TIMING.championDelayMs + 50); });
    expect(container.querySelector('[data-bracket]').dataset.phase).toBe('film');
    expect(queryByTestId('film').dataset.teams).toBe('red');
    expect(queryByTestId('film').dataset.kicker).toBe('T&T bracket · Champions');
    expect(queryByTestId('film').dataset.hide).toBe('true');
    expect(onChampion).toHaveBeenCalledWith(expect.objectContaining({ team: 'red' }));
    await act(async () => { vi.advanceTimersByTime(FINALE_MS + 50); });
    expect(container.querySelector('[data-bracket]').dataset.phase).toBe('crowned');
    expect(container.querySelector('.pj-br__crown').textContent).toBe('Champion');
    expect(onPhase.mock.calls.map((c) => c[0])).toEqual(['tree', 'champion', 'film', 'crowned']);
  });

  it('taking back the final takes the champion away', async () => {
    const semis = play(four(), ['r0m0', 'blue'], ['r0m1', 'red']);
    const { container, rerender } = render(view(semis));
    rerender(view(play(semis, ['r1m0', 'red'])));
    await act(async () => { vi.advanceTimersByTime(BRACKET_TIMING.championDelayMs + FINALE_MS + 100); });
    rerender(view(semis));
    expect(container.querySelector('[data-bracket]').dataset.phase).toBe('tree');
    expect(container.querySelector('.pj-br__crown')).toBeNull();
  });

  it('a final decided long ago is just the finished, crowned tree: no film', () => {
    const old = { ...play(four(), ['r0m0', 'blue'], ['r0m1', 'red'], ['r1m0', 'blue']), at: Date.now() - 10 * 60 * 1000 };
    const { container, queryByTestId } = render(view(old));
    expect(container.querySelector('[data-bracket]').dataset.phase).toBe('crowned');
    expect(queryByTestId('film')).toBeNull();
    expect(container.querySelector('[data-match="r1m0"]').dataset.champion).toBe('1');
  });

  it('low power: no pulse, no chime, the same finished picture', () => {
    setLowPowerPreference(true);
    const { container, rerender } = render(view(four(), { sounds: true }));
    expect(container.querySelector('[data-bracket]').dataset.still).toBe('1');
    rerender(view(play(four(), ['r0m0', 'blue']), { sounds: true }));
    expect(playTones).not.toHaveBeenCalled();
    expect(container.querySelector('[data-match="r1m0"] .pj-br__row[data-team="blue"]')).not.toBeNull();
  });

  it('renderChampion replaces the film', async () => {
    const renderChampion = vi.fn(() => <div data-testid="mine" />);
    const semis = play(four(), ['r0m0', 'blue'], ['r0m1', 'red']);
    const { queryByTestId, rerender } = render(view(semis, { renderChampion }));
    rerender(view(play(semis, ['r1m0', 'blue']), { renderChampion }));
    await act(async () => { vi.advanceTimersByTime(BRACKET_TIMING.championDelayMs + 50); });
    expect(queryByTestId('mine')).not.toBeNull();
    expect(queryByTestId('film')).toBeNull();
    expect(renderChampion).toHaveBeenCalledWith(expect.objectContaining({ champion: 'blue', teams: ['blue'], night: '2026-12-02' }));
  });
});
