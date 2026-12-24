import { DIALOG_GAP, dialogRoom } from '@/components/form-dialog-layout';

const phone = { windowHeight: 932, insetTop: 59, insetBottom: 34, verticalMargin: 0 };

describe('dialogRoom', () => {
  it('only limits the height while the keyboard is closed', () => {
    expect(dialogRoom({ ...phone, overlap: 0 })).toEqual({ maxHeight: 932 - 59 - 34 - 2 * DIALOG_GAP });
    expect(dialogRoom({ ...phone, overlap: 34 })).toEqual({ maxHeight: 932 - 59 - 34 - 2 * DIALOG_GAP });
    expect(dialogRoom({ ...phone, overlap: 0, verticalMargin: 44 })).toEqual({ maxHeight: 932 - 59 - 34 - 88 });
  });

  it('fits the dialog between the status bar and the keyboard', () => {
    const room = dialogRoom({ ...phone, overlap: 346 });
    expect(room).toEqual({ marginTop: DIALOG_GAP, marginBottom: 324, maxHeight: 503 });
    // Bottom edge of the dialog: Paper's safe area plus the margin, just above the keyboard.
    expect(phone.insetBottom + 324).toBe(346 + DIALOG_GAP);
  });
});
