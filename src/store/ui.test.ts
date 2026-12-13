import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { FAKE_PICKED } from '../platform/fake/dialog';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';

const setup = () => {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
  const store = createAppStore(platform);
  return { platform, s: () => store.app.getState() };
};

describe('pickFolder', () => {
  it('passes the current folder and returns the pick', async () => {
    const { platform, s } = setup();
    await expect(s().pickFolder('C:\\Users\\fake\\Videos')).resolves.toBe(FAKE_PICKED);
    expect(platform.dialog.calls).toEqual(['C:\\Users\\fake\\Videos']);
  });

  it('cancel returns null without a toast', async () => {
    const { platform, s } = setup();
    platform.dialog.answer(null);
    await expect(s().pickFolder()).resolves.toBeNull();
    expect(s().toast).toBeNull();
  });

  it('a failing dialog returns null and says why', async () => {
    const { platform, s } = setup();
    platform.dialog.pickFolder = () => Promise.reject('dialog.open not allowed');
    await expect(s().pickFolder()).resolves.toBeNull();
    expect(s().toast?.text).toContain('dialog.open not allowed');
  });
});

describe('sheet', () => {
  it('opens, closes, and closes when the view changes', () => {
    const { s } = setup();
    s().openSheet({ kind: 'task', id: 't1' });
    expect(s().sheet).toEqual({ kind: 'task', id: 't1' });
    s().closeSheet();
    expect(s().sheet).toBeNull();
    s().openSheet({ kind: 'queue' });
    s().setView('history');
    expect(s().sheet).toBeNull();
  });
});

describe('anchor', () => {
  it('setView carries it, a plain setView drops it, clearAnchor clears it', () => {
    const { s } = setup();
    s().setView('settings', 'deps');
    expect(s()).toMatchObject({ view: 'settings', anchor: 'deps' });
    s().clearAnchor();
    expect(s().anchor).toBeNull();
    s().setView('settings', 'deps');
    s().setView('queue');
    expect(s().anchor).toBeNull();
  });
});
