import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ChurchEventsPromo from './ChurchEventsPromo.jsx';
import PromoSlide from '../PromoSlide.jsx';
import { previewPromo } from '../../lib/promos.js';

describe('ChurchEventsPromo', () => {
  it('draws a card per event with its date tile', () => {
    const promo = previewPromo('churchEvents', [], '2026-12-02');
    const { container } = render(<PromoSlide promo={promo} />);
    expect(container.querySelectorAll('.church-events__event')).toHaveLength(6);
    expect(container.textContent).toContain('Upcoming events');
    expect(container.textContent).toContain('Christmas Concert');
    expect(container.textContent).toContain('Sunday · 11 AM');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Children’s Performance, DEC 6');
  });

  it('draws nothing with no events', () => {
    const { container } = render(<ChurchEventsPromo promo={{ events: [] }} />);
    expect(container.innerHTML).toBe('');
  });
});
