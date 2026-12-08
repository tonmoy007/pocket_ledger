import { initialSchema } from './001-initial-schema';
import { merchantKey } from './002-merchant-key';
import type { Migration } from './types';

export type { Migration } from './types';

export const MIGRATIONS: readonly Migration[] = [initialSchema, merchantKey];
