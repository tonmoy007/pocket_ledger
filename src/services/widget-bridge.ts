import { requireOptionalNativeModule } from 'expo';

export type WidgetKind = 'quick_add' | 'today';

/** The Android side of the home screen widgets (`modules/pocket-widgets`). */
export interface WidgetBridge {
  /** Stores the text encrypted with a key held by the phone and redraws every widget. */
  setSnapshot(json: string): Promise<void>;
  /** Deletes the stored text; the widgets then ask for the app to be opened. */
  clear(): Promise<void>;
  /** False when the launcher cannot place a widget for the app. */
  canPin(): Promise<boolean>;
  /** Asks the launcher to place a widget. True when it took the request. */
  pin(kind: WidgetKind): Promise<boolean>;
}

/** Null on iOS and in a build made before the widgets. */
export const widgetBridge: WidgetBridge | null = requireOptionalNativeModule<WidgetBridge>('PocketWidgets');
