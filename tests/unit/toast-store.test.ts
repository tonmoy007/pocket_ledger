import { TOAST_ACTION_DURATION_MS, TOAST_DURATION_MS, toastTimeout, useToastStore } from '@/stores/toast-store';

describe('toast store', () => {
  beforeEach(() => {
    const current = useToastStore.getState().current;
    if (current !== null) useToastStore.getState().hide(current.id);
  });

  it('shows one toast at a time and keeps an Undo up longer', () => {
    const first = useToastStore.getState().show({ message: 'Saved', tone: 'neutral' });
    expect(useToastStore.getState().current?.duration).toBe(TOAST_DURATION_MS);
    const second = useToastStore.getState().show({ message: 'Saved ৳250', tone: 'expense', action: { label: 'Undo', onPress: () => undefined } });
    expect(second).not.toBe(first);
    expect(useToastStore.getState().current).toMatchObject({ id: second, message: 'Saved ৳250', duration: TOAST_ACTION_DURATION_MS });
  });

  it('hides only the toast it was asked to hide', () => {
    const old = useToastStore.getState().show({ message: 'Old', tone: 'neutral' });
    const shown = useToastStore.getState().show({ message: 'New', tone: 'neutral' });
    useToastStore.getState().hide(old);
    expect(useToastStore.getState().current?.id).toBe(shown);
    useToastStore.getState().hide(shown);
    expect(useToastStore.getState().current).toBeNull();
  });
});

describe('toastTimeout', () => {
  it('keeps the toast duration when the phone asks for nothing longer', () => {
    expect(toastTimeout(TOAST_ACTION_DURATION_MS, TOAST_ACTION_DURATION_MS)).toBe(TOAST_ACTION_DURATION_MS);
    expect(toastTimeout(4_000, 0)).toBe(4_000);
  });

  it('waits as long as the accessibility timeout asks', () => {
    expect(toastTimeout(TOAST_ACTION_DURATION_MS, 60_000)).toBe(60_000);
  });

  it('never closes sooner than its own duration, and ignores a bad value', () => {
    expect(toastTimeout(TOAST_ACTION_DURATION_MS, 1_000)).toBe(TOAST_ACTION_DURATION_MS);
    expect(toastTimeout(TOAST_DURATION_MS, Number.NaN)).toBe(TOAST_DURATION_MS);
  });
});
