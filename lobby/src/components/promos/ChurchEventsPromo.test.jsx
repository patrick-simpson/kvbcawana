import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import ChurchEventsPromo from './ChurchEventsPromo.jsx';
import PromoSlide from '../PromoSlide.jsx';
import { previewPromo } from '../../lib/promos.js';
import { eventSlideSec } from '../../lib/churchEvents.js';

afterEach(() => { vi.useRealTimers(); });

describe('ChurchEventsPromo', () => {
  it('one at a time is the default, and steps through every event', () => {
    vi.useFakeTimers();
    const promo = previewPromo('churchEvents', [], '2026-12-02');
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
