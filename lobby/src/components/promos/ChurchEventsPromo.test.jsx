import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import ChurchEventsPromo, { CHRISTMAS_TEXTURES } from './ChurchEventsPromo.jsx';
import { LobbyLiveContext } from '../../lib/lobbyLive.jsx';
import PromoSlide from '../PromoSlide.jsx';
import { previewPromo } from '../../lib/promos.js';
import { eventSlideSec } from '../../lib/churchEvents.js';

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('ChurchEventsPromo', () => {
  it('the spotlight is the default: one event large, all listed, the light moving down the list', () => {
    vi.useFakeTimers();
    const promo = previewPromo('churchEvents', [], '2026-12-02');
    expect(promo?.layout).toBe('spotlight');
    expect(promo?.christmas).toBe(true);
    const { container } = render(<PromoSlide promo={promo} />);
    expect(container.querySelector('.church-events--spotlight.church-events--christmas')).not.toBeNull();
    expect(container.querySelectorAll('.church-events__row')).toHaveLength(6);
    expect(container.querySelector('.church-events__lights, .church-events__scene')).not.toBeNull();
    const lit = () => [...container.querySelectorAll('.church-events__row')].findIndex((n) => n.classList.contains('is-on'));
    const big = () => [...container.querySelectorAll('.church-events__slide')].map((n) => n.querySelector('.church-events__name')?.textContent);
    expect(lit()).toBe(0);
    expect(big()).toContain('Children’s Performance');
    act(() => { vi.advanceTimersByTime(eventSlideSec(promo.events[0], '2026-12-02', 'spotlight') * 1000); });
    expect(lit()).toBe(1);
    expect(big()).toContain('Christmas Caroling');
  });

  it('the Christmas backgrounds take turns, a different one each showing, all nine', () => {
    const promo = previewPromo('churchEvents', [], '2026-12-02');
    const seen = [];
    for (let i = 0; i < CHRISTMAS_TEXTURES.length * 2; i += 1) {
      const { container, unmount } = render(<PromoSlide promo={promo} />);
      const cls = [...container.querySelector('.church-events').classList].find((c) => c.startsWith('church-events--tex-'));
      seen.push(cls?.replace('church-events--tex-', ''));
      unmount();
    }
    const first = CHRISTMAS_TEXTURES.indexOf(seen[0]);
    expect(seen).toEqual(seen.map((_, i) => CHRISTMAS_TEXTURES[(first + i) % CHRISTMAS_TEXTURES.length]));
    expect(new Set(seen).size).toBe(9);
  });

  it('a 3D scene comes in two pictures, lights out and lit, in place of the drawn lights and sprigs', () => {
    const promo = previewPromo('churchEvents', [], '2026-12-02');
    const kinds = {};
    for (let i = 0; i < CHRISTMAS_TEXTURES.length; i += 1) {
      const { container, unmount } = render(<PromoSlide promo={promo} />);
      const tex = CHRISTMAS_TEXTURES.find((t) => container.querySelector(`.church-events--tex-${t}`));
      kinds[tex] = [container.querySelectorAll('.church-events__scene img').length, container.querySelectorAll('.church-events__lights, .church-events__sprigs').length];
      unmount();
    }
    for (const t of ['mantel', 'village', 'table']) expect(kinds[t]).toEqual([2, 0]);
    for (const t of ['pines', 'linen', 'snow', 'plaid', 'giftwrap', 'watercolour']) expect(kinds[t]).toEqual([0, 2]);
  });

  it('the plain look outside December: no lights', () => {
    const promo = previewPromo('churchEvents', [], '2027-01-20', null, null, 'spotlight');
    expect(promo?.christmas).toBe(false);
    const { container } = render(<PromoSlide promo={promo} />);
    expect(container.querySelector('.church-events--christmas')).toBeNull();
    expect(container.querySelector('.church-events__lights')).toBeNull();
  });

  it('one at a time steps through every event', () => {
    vi.useFakeTimers();
    const promo = previewPromo('churchEvents', [], '2026-12-02', null, null, 'one');
    expect(promo?.layout).toBe('one');
    const { container } = render(<PromoSlide promo={promo} />);
    const titles = () => [...container.querySelectorAll('.church-events__slide')].map((n) => n.querySelector('.church-events__name')?.textContent);
    expect(titles()).toContain('Children’s Performance');
    expect(container.querySelectorAll('.church-events__dot')).toHaveLength(6);
    act(() => { vi.advanceTimersByTime(eventSlideSec(promo.events[0], '2026-12-02') * 1000); });
    expect(titles()).toContain('Christmas Caroling');
    expect(container.querySelectorAll('.church-events__dot.is-on')).toHaveLength(1);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Children’s Performance, DEC 6');
  });

  it('the slider waits while a name is on screen, then carries on where it left off', () => {
    vi.useFakeTimers();
    const promo = previewPromo('churchEvents', [], '2026-12-02', null, null, 'one');
    const first = eventSlideSec(promo.events[0], '2026-12-02') * 1000;
    const live = (nameUp) => ({ weather: null, checkedIn: null, nameUp });
    const { container, rerender } = render(<LobbyLiveContext.Provider value={live(false)}><PromoSlide promo={promo} /></LobbyLiveContext.Provider>);
    const on = () => container.querySelector('.church-events__dot.is-on');
    const dots = () => [...container.querySelectorAll('.church-events__dot')];
    act(() => { vi.advanceTimersByTime(first - 2000); });
    rerender(<LobbyLiveContext.Provider value={live(true)}><PromoSlide promo={promo} /></LobbyLiveContext.Provider>);
    act(() => { vi.advanceTimersByTime(30000); });
    expect(dots().indexOf(on())).toBe(0);
    rerender(<LobbyLiveContext.Provider value={live(false)}><PromoSlide promo={promo} /></LobbyLiveContext.Provider>);
    act(() => { vi.advanceTimersByTime(1990); });
    expect(dots().indexOf(on())).toBe(0);
    act(() => { vi.advanceTimersByTime(20); });
    expect(dots().indexOf(on())).toBe(1);
  });

  it('all on one screen draws every event', () => {
    const promo = previewPromo('churchEvents', [], '2026-12-02', null, null, 'list');
    const { container } = render(<PromoSlide promo={promo} />);
    expect(container.querySelectorAll('.church-events__event')).toHaveLength(6);
    expect(container.textContent).toContain('Upcoming events');
    expect(container.textContent).toContain('Christmas Concert');
    expect(container.textContent).toContain('Sunday · 11 AM');
  });

  it('draws nothing with no events', () => {
    const { container } = render(<ChurchEventsPromo promo={{ events: [] }} />);
    expect(container.innerHTML).toBe('');
  });
});
