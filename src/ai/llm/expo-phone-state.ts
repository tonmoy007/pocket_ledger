import * as Battery from 'expo-battery';
import * as Device from 'expo-device';

import type { PhoneState } from './governor';

/** Battery and RAM from Expo modules (D-138). Read before each model step; never logged. */
export async function readPhoneState(): Promise<PhoneState> {
  const [power, lowPower] = await Promise.all([
    Battery.getPowerStateAsync().catch(() => null),
    Battery.isLowPowerModeEnabledAsync().catch(() => false),
  ]);
  const level = power !== null && power.batteryLevel >= 0 ? power.batteryLevel : null;
  const charging =
    power !== null && (power.batteryState === Battery.BatteryState.CHARGING || power.batteryState === Battery.BatteryState.FULL);
  return {
    batteryLevel: level,
    charging,
    lowPowerMode: lowPower || (power?.lowPowerMode ?? false),
    totalRamBytes: typeof Device.totalMemory === 'number' && Device.totalMemory > 0 ? Device.totalMemory : null,
  };
}
