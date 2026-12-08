import type { CategoryType } from './default-categories';

export interface Category {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
  readonly isDefault: boolean;
}
