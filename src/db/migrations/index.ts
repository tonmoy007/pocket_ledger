import { initialSchema } from './001-initial-schema';
import { merchantKey } from './002-merchant-key';
import { receiptParts } from './003-receipt-parts';
import { categoryOrder } from './004-category-order';
import { safeLedger } from './005-safe-ledger';
import { derivedCache } from './006-derived-cache';
import { recurringBills } from './007-recurring-bills';
import { habitLoopH1 } from './008-habit-loop-h1';
import { receiptLinks } from './009-receipt-links';
import { lineCategories } from './010-line-categories';
import { helpersWorkflows } from './011-helpers-workflows';
import { habitLoopH3H2 } from './012-habit-loop-h3-h2';
import { shoppingList } from './013-shopping-list';
import { receiptNames } from './014-receipt-names';
import { wallets } from './015-wallets';
import { itemCategories } from './016-item-categories';
import { typedItems } from './017-typed-items';
import { itemPrices } from './018-item-prices';
import { shopNotes } from './019-shop-notes';
import { shopQuestions } from './020-shop-questions';
import type { Migration } from './types';

export type { Migration } from './types';

export const MIGRATIONS: readonly Migration[] = [initialSchema, merchantKey, receiptParts, categoryOrder, safeLedger, derivedCache, recurringBills, habitLoopH1, receiptLinks, lineCategories, helpersWorkflows, habitLoopH3H2, shoppingList, receiptNames, wallets, itemCategories, typedItems, itemPrices, shopNotes, shopQuestions];
