import { z } from 'zod';

/**
 * Switches for the helpers and workflows (D-126, D-128) and the phone settings kept for the model
 * work (D-131, D-132). Device-only (`DEVICE_ONLY_SETTING_KEYS`): they describe this phone and are
 * neither backed up nor overwritten by a restore. Ids not known to this version are kept and ignored.
 */
export const HELPER_MODES = ['model_when_ready', 'rules_only'] as const;
export type HelperMode = (typeof HELPER_MODES)[number];

/** D-131: the cut-off is a setting, 5% to 50% in steps of 5, default 15%. */
export const BATTERY_CUTOFF_MIN = 5;
export const BATTERY_CUTOFF_MAX = 50;
export const BATTERY_CUTOFF_STEP = 5;
export const BATTERY_CUTOFF_DEFAULT = 15;

const switchId = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);

export const helperSwitchSchema = z.object({ on: z.boolean(), mode: z.enum(HELPER_MODES) }).strict();
export type HelperSwitch = z.infer<typeof helperSwitchSchema>;

/**
 * The on-device model (D-166, D-167): off by default. `on` is the user's switch; `check` holds the
 * last 10-second check (load time and speed only, never a prompt or an answer). Device-only.
 */
export const modelCheckSchema = z
  .object({
    loadMs: z.number().int().min(0).max(600_000),
    tokensPerSecond: z.number().min(0).max(10_000),
    answerMs: z.number().int().min(0).max(600_000),
    checkedAt: z.string().min(10).max(40),
  })
  .strict();
export type ModelCheck = z.infer<typeof modelCheckSchema>;

export const modelSettingsSchema = z
  .object({
    on: z.boolean(),
    modelId: z.string().regex(/^[a-z0-9_]{2,60}$/),
    check: modelCheckSchema.nullable(),
  })
  .strict();
export type ModelSettings = z.infer<typeof modelSettingsSchema>;

export const aiSettingsSchema = z
  .object({
    /** Master "Use AI helpers". Off: every helper is skipped and the app works by hand as before. */
    helpersOn: z.boolean(),
    /** Per helper, only where the user changed it; others use their default. */
    helpers: z.record(switchId, helperSwitchSchema).refine((value) => Object.keys(value).length <= 40, 'Too many helpers'),
    /** Per built-in workflow on/off, only where changed; workflows are on by default. */
    workflows: z.record(switchId, z.boolean()).refine((value) => Object.keys(value).length <= 40, 'Too many workflows'),
    batteryCutoff: z
      .number()
      .int()
      .min(BATTERY_CUTOFF_MIN)
      .max(BATTERY_CUTOFF_MAX)
      .refine((value) => value % BATTERY_CUTOFF_STEP === 0, 'Steps of 5'),
    /** D-132: the phone profile shows only when the user turns this on. */
    showPhoneDetails: z.boolean(),
    /** Absent in settings saved before the model shipped: read as off. */
    model: modelSettingsSchema.optional(),
  })
  .strict();

export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const DEFAULT_AI_SETTINGS: AiSettings = {
  helpersOn: true,
  helpers: {},
  workflows: {},
  batteryCutoff: BATTERY_CUTOFF_DEFAULT,
  showPhoneDetails: false,
};

export const DEFAULT_HELPER_SWITCH: HelperSwitch = { on: true, mode: 'model_when_ready' };

export function helperSwitch(settings: AiSettings, helperId: string): HelperSwitch {
  return settings.helpers[helperId] ?? DEFAULT_HELPER_SWITCH;
}

export function isHelperOn(settings: AiSettings, helperId: string): boolean {
  return settings.helpersOn && helperSwitch(settings, helperId).on;
}

/** True only when the user turned the on-device model on (off by default, D-167). */
export function isModelOn(settings: AiSettings): boolean {
  return settings.helpersOn && settings.model?.on === true;
}

export function isWorkflowOn(settings: AiSettings, workflowId: string): boolean {
  return settings.workflows[workflowId] ?? true;
}

/** The next battery cut-off one step up or down, kept within 5% to 50%. */
export function stepBatteryCutoff(current: number, direction: 1 | -1): number {
  return Math.min(BATTERY_CUTOFF_MAX, Math.max(BATTERY_CUTOFF_MIN, current + direction * BATTERY_CUTOFF_STEP));
}
