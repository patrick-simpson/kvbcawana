import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AppMode } from '../types.js';
import { addSkipDate, effectiveScheduleConfig, overlayEntries, removeSkipDate, setCalendarSkips } from '../lib/scheduleOverlay.js';
import { NO_SKIPS } from '../lib/calendarSkips.js';
import { QuickNav, QuickNavItems } from './QuickNav.jsx';

// The church calendar's cancelled nights in the PC's own Skip Weeks menu: this PC has the last word.
const off = { noClub: true, label: 'No Awana this week' };
const nights = ['2026-12-23', '2026-12-30', '2027-02-17', '2027-04-21', '2027-05-26', '2027-06-02', '2027-06-09'];

const open = () => {
  render(
    <QuickNav now={new Date('2026-12-17T12:00:00')} state={{ mode: AppMode.COUNTDOWN, target: new Date('2027-01-06T18:00:00') }}
      isOverride={false} onSelect={() => {}} onResume={() => {}} socketStatus="connected" />,
  );
  fireEvent.click(screen.getByText('Skip Weeks'));
};

describe('Skip Weeks', () => {
  beforeEach(() => setCalendarSkips({ dates: Object.fromEntries(nights.map((d) => [d, off])), through: '2027-05-19' }));
  afterEach(() => {
    cleanup();
    for (const key of Object.keys(overlayEntries())) removeSkipDate(key);
    setCalendarSkips(NO_SKIPS);
  });

  it('turns club back on for a night the calendar cancelled, and Undo hands it back', () => {
    open();
    fireEvent.click(screen.getAllByRole('button', { name: 'Turn club on' })[0]);
    expect(screen.getByText('2026-12-23 — club is on')).toBeTruthy();
    expect(effectiveScheduleConfig().specialDates).not.toHaveProperty('2026-12-23');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('2026-12-23 — no club (No Awana this week)')).toBeTruthy();
    expect(effectiveScheduleConfig().specialDates['2026-12-23'].noClub).toBe(true);
  });

  it.each([['the hover panel', false], ['the touch sheet', true]])('%s: a "Turn club on" there is no room for says so on that night\'s row (IP-20261223-12)', (_, touch) => {
    // Thirty dates still to come (made up, far ahead): the menu is full and nothing can be let go.
    for (let i = 0; i < 30; i++) addSkipDate(`2099-01-${String(i + 1).padStart(2, '0')}`, 'No club');
    if (touch) {
      render(<QuickNavItems touch now={new Date('2026-12-17T12:00:00')} state={{ mode: AppMode.COUNTDOWN, target: new Date('2027-01-06T18:00:00') }}
        isOverride={false} onSelect={() => {}} onResume={() => {}} socketStatus="connected" />);
      fireEvent.click(screen.getByText('Skip Weeks'));
    } else open();
    const row = () => screen.getByText(/^2026-12-23 —/).closest('li');
    expect(screen.queryByRole('alert')).toBe(null);
    fireEvent.click(within(row()).getByRole('button', { name: 'Turn club on' }));
    expect(within(row()).getByRole('alert').textContent).toMatch(/Too many overrides/);
    expect(overlayEntries()).not.toHaveProperty('2026-12-23');
    // Undo one: the message goes, and now there is room.
    fireEvent.click(screen.getAllByRole('button', { name: 'Undo' })[0]);
    expect(screen.queryByRole('alert')).toBe(null);
    fireEvent.click(within(row()).getByRole('button', { name: 'Turn club on' }));
    expect(screen.queryByRole('alert')).toBe(null);
    expect(screen.getByText('2026-12-23 — club is on')).toBeTruthy();
  });

  it('lists six nights, and always this PC\'s own, so each can be undone', () => {
    open();
    expect(screen.getAllByText(/no club \(/)).toHaveLength(6);
    act(() => { addSkipDate('2027-09-15', 'No club (set at the projector)'); });
    expect(screen.getByText(/^2027-09-15 — no club/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
  });
});
