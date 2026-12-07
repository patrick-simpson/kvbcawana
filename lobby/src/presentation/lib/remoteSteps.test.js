import { afterEach, describe, expect, it, vi } from 'vitest';
import { PENDING_GO_MS, onRemoteGo, remoteGo, resetRemoteGoForTest } from './remoteSteps.js';

afterEach(() => { vi.useRealTimers(); resetRemoteGoForTest(); });

describe('remoteGo before the deck is mounted', () => {
  it('hands a go nobody heard to the first listener that subscribes, once', () => {
    expect(remoteGo(3)).toBe(false);
    const first = vi.fn();
    const off = onRemoteGo(first);
    expect(first).toHaveBeenCalledExactlyOnceWith(3);
    off();
    const second = vi.fn();
    onRemoteGo(second)();
    expect(second).not.toHaveBeenCalled();
  });

  it('keeps only the newest unheard go', () => {
    remoteGo(2);
    remoteGo(5);
    const fn = vi.fn();
    onRemoteGo(fn)();
    expect(fn).toHaveBeenCalledExactlyOnceWith(5);
  });

  it('drops a go that is too old to mean anything now', () => {
    vi.useFakeTimers();
    remoteGo(4);
    vi.advanceTimersByTime(PENDING_GO_MS + 1);
    const fn = vi.fn();
    onRemoteGo(fn)();
    expect(fn).not.toHaveBeenCalled();
  });

  it('a go with a listener present goes straight through and is not buffered', () => {
    const live = vi.fn();
    const off = onRemoteGo(live);
    expect(remoteGo(1)).toBe(true);
    expect(live).toHaveBeenCalledWith(1);
    off();
    const late = vi.fn();
    onRemoteGo(late)();
    expect(late).not.toHaveBeenCalled();
  });
});
