/**
 * The resource governor (D-131): checked before every model step. When it says no, the helper
 * takes its rules path silently. Pure, so it is tested without a phone.
 *
 * Free memory and heat need the small native module of D-138, which is not built; until then the
 * phone's total RAM against the catalog minimum stands in for free memory, and heat is not read.
 */
export interface PhoneState {
  /** 0 to 1, or null when the phone does not say. */
  readonly batteryLevel: number | null;
  readonly charging: boolean;
  readonly lowPowerMode: boolean;
  /** Bytes, or null when unknown. */
  readonly totalRamBytes: number | null;
}

export type GovernorVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: 'battery_low' | 'battery_saver' | 'too_little_ram' | 'ram_unknown' };

export interface GovernorLimits {
  /** Whole percent, the user's cut-off (5 to 50, default 15). */
  readonly batteryCutoff: number;
  readonly minRamBytes: number;
}

export function governor(phone: PhoneState, limits: GovernorLimits): GovernorVerdict {
  if (phone.totalRamBytes === null) return { allowed: false, reason: 'ram_unknown' };
  if (phone.totalRamBytes < limits.minRamBytes) return { allowed: false, reason: 'too_little_ram' };
  if (phone.lowPowerMode) return { allowed: false, reason: 'battery_saver' };
  if (!phone.charging && phone.batteryLevel !== null && phone.batteryLevel * 100 < limits.batteryCutoff) {
    return { allowed: false, reason: 'battery_low' };
  }
  return { allowed: true };
}
