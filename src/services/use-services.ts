import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo } from 'react';

import { expoImagePreparer } from '@/ai/receipt/image-preparer';
import { getOcrProvider } from '@/ai/receipt/ocr-provider';
import { useDatabase } from '@/db/database-provider';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import { useSettingsStore } from '@/stores/settings-store';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useUndoStore } from '@/stores/undo-store';

import { createCategorySuggester, type CategorySuggester } from '@/ai/category/category-suggester';
import { appModelAccess, appModelSession } from '@/ai/llm/app-model';
import { helperSwitch, isHelperOn } from '@/domain/ai/ai-settings';
import { createHelperStats, type HelperStatsService } from '@/ai/helpers/helper-stats';
import { createWorkflowRunner, type WorkflowRunner } from '@/ai/workflows/workflow-runner';

import { createAskService, type AskService } from './ask-service';
import { createBackupService, type BackupService } from './backup-service';
import { createCategoryService, type CategoryService } from './category-service';
import { createCleanupService, type CleanupService } from './cleanup-service';
import { createCurrencyService, type CurrencyService } from './currency-service';
import { expoBackupPlatform } from './expo-backup-platform';
import { expoResetFiles } from './expo-reset-files';
import { expoSafetyVault } from './expo-safety-vault';
import { createDashboardService, type DashboardService } from './dashboard-service';
import { createEntryItemsService, type EntryItemsService } from './entry-items-service';
import { createEntryTextService, type EntryTextService } from './entry-text-service';
import { createEntryCategoryService, type EntryCategoryService } from './entry-category-service';
import { createGroupService, type GroupService } from './group-service';
import { createHabitService, type HabitService } from './habit-service';
import { createInsightService, type InsightService } from './insight-service';
import { createItemTrendService, type ItemTrendService } from './item-trend-service';
import { createLedgerService, type LedgerService } from './ledger-service';
import { createLimitService, type LimitService } from './limit-service';
import { createLineCategoryService, type LineCategoryService } from './line-category-service';
import { createLoopService, type LoopService } from './loop-service';
import { expoReceiptImageStore } from './receipt-image-store';
import { createRecurringService, type RecurringService } from './recurring-service';
import { createReportService, type ReportService } from './report-service';
import { createReceiptLinkService, type ReceiptLinkService } from './receipt-link-service';
import { createReceiptScanner, type ReceiptScanner } from './receipt-scanner';
import { createReceiptService, type ReceiptImageStore, type ReceiptService } from './receipt-service';
import { createResetService, type ResetService } from './reset-service';
import { createSettingsService, type SettingsService } from './settings-service';
import { createReceiptMatchService, type ReceiptMatchService } from './receipt-match-service';
import { createShopService, type ShopService } from '@/services/shop-service';
import { createShoppingService, type ShoppingService } from './shopping-service';
import { createTransactionService, type TransactionService } from './transaction-service';
import { createWalletService, type WalletService } from './wallet-service';

export function useSettingsService(): SettingsService {
  const { executor } = useDatabase();
  return useMemo(() => createSettingsService(createSettingsRepository(executor)), [executor]);
}

export function useLedgerService(): LedgerService {
  const { executor } = useDatabase();
  return useMemo(() => createLedgerService(executor), [executor]);
}

export function useCategoryService(): CategoryService {
  const { executor } = useDatabase();
  return useMemo(() => createCategoryService({ db: executor, newId: randomUUID }), [executor]);
}

/**
 * A fresh suggester per screen, so each entry form learns from everything saved before it opened.
 * Opening the screen also starts loading the on-device model when it is on and allowed
 * (docs/models.md rule 4: load when the screen opens, not on the tap).
 */
export function useCategorySuggester(): CategorySuggester {
  const { executor } = useDatabase();
  useEffect(() => {
    // Only when this helper may use the model: never for a helper that is off or set to rules only.
    const ai = useSettingsStore.getState().ai;
    if (!isHelperOn(ai, 'category_suggester') || helperSwitch(ai, 'category_suggester').mode !== 'model_when_ready') return;
    appModelAccess()
      .availability()
      .catch(() => undefined);
  }, []);
  return useMemo(() => createCategorySuggester(executor, { ai: () => useSettingsStore.getState().ai, model: appModelAccess() }), [executor]);
}

export function useDashboardService(): DashboardService {
  const { executor } = useDatabase();
  return useMemo(() => createDashboardService(executor), [executor]);
}

export function useRecurringService(): RecurringService {
  const { executor } = useDatabase();
  return useMemo(() => createRecurringService({ db: executor, newId: randomUUID }), [executor]);
}

export function useHabitService(): HabitService {
  const { executor } = useDatabase();
  return useMemo(() => createHabitService({ db: executor, newId: randomUUID }), [executor]);
}

export function useWalletService(): WalletService {
  const { executor } = useDatabase();
  return useMemo(() => createWalletService({ db: executor, newId: randomUUID }), [executor]);
}

export function useLoopService(): LoopService {
  const { executor } = useDatabase();
  return useMemo(() => createLoopService({ db: executor, newId: randomUUID }), [executor]);
}

export function useShoppingService(): ShoppingService {
  const { executor } = useDatabase();
  return useMemo(() => createShoppingService({ db: executor, newId: randomUUID }), [executor]);
}

export function useReceiptLinkService(): ReceiptLinkService {
  const { executor } = useDatabase();
  return useMemo(() => createReceiptLinkService({ db: executor, newId: randomUUID }), [executor]);
}

export function useGroupService(): GroupService {
  const { executor } = useDatabase();
  return useMemo(() => createGroupService({ db: executor }), [executor]);
}

export function useEntryCategoryService(): EntryCategoryService {
  const { executor } = useDatabase();
  return useMemo(() => createEntryCategoryService({ db: executor, newId: randomUUID }), [executor]);
}

export function useEntryItemsService(): EntryItemsService {
  const { executor } = useDatabase();
  return useMemo(() => createEntryItemsService(executor), [executor]);
}

export function useEntryTextService(): EntryTextService {
  const { executor } = useDatabase();
  return useMemo(() => createEntryTextService(executor), [executor]);
}

export function useLineCategoryService(): LineCategoryService {
  const { executor } = useDatabase();
  return useMemo(() => createLineCategoryService({ db: executor, newId: randomUUID }), [executor]);
}

export function useLimitService(): LimitService {
  const { executor } = useDatabase();
  return useMemo(() => createLimitService({ db: executor, newId: randomUUID }), [executor]);
}

export function useItemTrendService(): ItemTrendService {
  const { executor } = useDatabase();
  return useMemo(() => createItemTrendService(executor), [executor]);
}

export function useReportService(): ReportService {
  const { executor } = useDatabase();
  return useMemo(() => createReportService(executor), [executor]);
}

export function useWorkflowRunner(): WorkflowRunner {
  const { executor } = useDatabase();
  return useMemo(() => createWorkflowRunner(executor, randomUUID, { ai: () => useSettingsStore.getState().ai }), [executor]);
}

export function useHelperStats(): HelperStatsService {
  const { executor } = useDatabase();
  return useMemo(() => createHelperStats(executor), [executor]);
}

export function useCleanupService(): CleanupService {
  const { executor } = useDatabase();
  return useMemo(() => createCleanupService(executor), [executor]);
}

export function useAskService(): AskService {
  const { executor } = useDatabase();
  return useMemo(() => createAskService(executor), [executor]);
}

export function useInsightService(): InsightService {
  const { executor } = useDatabase();
  return useMemo(() => createInsightService(executor, randomUUID), [executor]);
}

export interface TransactionServices {
  readonly transactions: TransactionService;
  readonly newId: () => string;
}

export function useTransactionServices(): TransactionServices {
  const { executor } = useDatabase();
  return useMemo(
    () => ({ transactions: createTransactionService({ db: executor, newId: randomUUID }), newId: randomUUID }),
    [executor],
  );
}

export interface ReceiptServices {
  readonly scanner: ReceiptScanner;
  readonly receipts: ReceiptService;
  readonly images: ReceiptImageStore;
  /** False where no text-recognition engine is approved (iOS for now). */
  readonly ocrAvailable: boolean;
  readonly newId: () => string;
}

export function useReceiptServices(): ReceiptServices {
  const { executor } = useDatabase();
  return useMemo(() => {
    const ocr = getOcrProvider();
    return {
      scanner: createReceiptScanner({ ocr, preparer: expoImagePreparer }),
      receipts: createReceiptService({
        db: executor,
        imageStore: expoReceiptImageStore,
        newId: randomUUID,
        keepImages: () => !useSettingsStore.getState().deleteReceiptImagesAfterSave,
      }),
      images: expoReceiptImageStore,
      ocrAvailable: ocr.available,
      newId: randomUUID,
    };
  }, [executor]);
}

export function useBackupService(): BackupService {
  const { executor } = useDatabase();
  return useMemo(
    () =>
      createBackupService({
        db: executor,
        platform: expoBackupPlatform,
        afterRestore: async () => {
          // Screens reload their lists on focus; settings and pending undo offers live in stores.
          useUndoStore.getState().reset();
          await createSettingsService(createSettingsRepository(executor)).load();
        },
      }),
    [executor],
  );
}

export function useCurrencyService(): CurrencyService {
  const { executor } = useDatabase();
  return useMemo(
    () =>
      createCurrencyService({
        db: executor,
        vault: expoSafetyVault,
        scanOpen: () => useReceiptScanStore.getState().phase !== 'idle',
        removePhotos: (receiptId) => expoReceiptImageStore.remove(receiptId),
        reload: async () => {
          useUndoStore.getState().reset();
          await createSettingsService(createSettingsRepository(executor)).load();
          useCaptureStore.getState().ledgerChanged();
        },
      }),
    [executor],
  );
}

export function useResetService(): ResetService {
  const { executor } = useDatabase();
  return useMemo(
    () =>
      createResetService({
        db: executor,
        files: expoResetFiles,
        scanOpen: () => useReceiptScanStore.getState().phase !== 'idle',
        importRunning: () => appModelSession().status() === 'importing',
        reload: async () => {
          useUndoStore.getState().reset();
          await createSettingsService(createSettingsRepository(executor)).load();
          // Also redraws the home screen widgets.
          useCaptureStore.getState().ledgerChanged();
        },
      }),
    [executor],
  );
}

export function useShopService(): ShopService {
  const { executor } = useDatabase();
  return useMemo(() => createShopService({ db: executor }), [executor]);
}

export function useReceiptMatchService(): ReceiptMatchService {
  const { executor } = useDatabase();
  return useMemo(() => createReceiptMatchService({ db: executor, newId: randomUUID }), [executor]);
}
