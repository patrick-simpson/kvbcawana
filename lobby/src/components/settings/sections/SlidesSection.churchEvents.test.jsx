import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

// Church events are saved on the Church events card, a sibling of the Calendar
// slides card. The slides card must read the list again after a save, or its
// "Church events" promo line goes stale until the page is reopened.
vi.mock('../../../lib/workerClient.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, getChurchEvents: vi.fn(() => Promise.resolve({ ok: true, body: { events: [] } })) };
});

import { getChurchEvents } from '../../../lib/workerClient.js';
import { CalendarSlidesCard } from './SlidesSection.jsx';
import { CHURCH_EVENTS_CHANGE_EVENT } from '../ChurchEventsCard.jsx';

afterEach(cleanup);

describe('CalendarSlidesCard and the Church events list', () => {
  it('reads the list again when the Church events card saves a change', async () => {
    vi.clearAllMocks();
    render(<CalendarSlidesCard form={{}} set={() => {}} today="2026-12-01" />);
    await act(async () => {});
    const before = getChurchEvents.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event(CHURCH_EVENTS_CHANGE_EVENT));
    });
    expect(getChurchEvents.mock.calls.length).toBe(before + 1);
  });
});
