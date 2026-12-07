import { cleanup, renderHook, waitFor, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// useRemoteScreen hands the panel the TV's settings. After the panel writes a
// change they must follow it, or the panel's own readings (panic mode, slide
// count, savedConfig) ignore what it just committed.

const world = vi.hoisted(() => ({ saved: /** @type {any[]} */ ([]) }));
vi.mock('../../hooks/useSync.js', () => ({ useSync: () => ({ signedIn: true, url: 'https://sync.test' }) }));
vi.mock('../../hooks/useScreenSync.js', () => ({
  listScreens: async () => ({ ok: true, screens: [] }),
  loadScreen: async () => ({ ok: true, screen: { id: 'tv1', name: 'Lobby TV' }, settings: { settings: { audioMuted: false } } }),
  saveScreenSettings: async (id, kind, next) => { world.saved.push(next); return { ok: true }; },
  renameScreen: async () => ({ ok: true }),
  forgetScreen: async () => ({ ok: true }),
  sendScreenAction: async () => ({ ok: true, delivered: true }),
}));

const { useRemoteScreen } = await import('./screens.jsx');

afterEach(() => { cleanup(); world.saved = []; });

describe('useRemoteScreen settings after a write', () => {
  it('returns the layer the panel just saved, not the one it opened with', async () => {
    const { result } = renderHook(() => useRemoteScreen({ id: 'tv1', kind: 'lobby' }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.settings.audioMuted).toBe(false);
    act(() => { result.current.change({ audioMuted: true }); });
    await waitFor(() => expect(world.saved).toHaveLength(1));
    await waitFor(() => expect(result.current.settings.audioMuted).toBe(true));
    // A second change keeps the first.
    act(() => { result.current.change({ keepScreenAwake: false }); });
    await waitFor(() => expect(result.current.settings).toMatchObject({ audioMuted: true, keepScreenAwake: false }));
  });
});
