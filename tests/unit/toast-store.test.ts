import { TOAST_ACTION_DURATION_MS, TOAST_DURATION_MS, useToastStore } from '@/stores/toast-store';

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
