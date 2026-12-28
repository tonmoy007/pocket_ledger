import { DatePicker } from '@/components/date-picker';
import { useKeyboardOverlap } from '@/components/use-keyboard-overlap';
import { SelectChip } from '@/components/select-chip';
import { foreignCurrencyMark } from '@/domain/receipt/currency-mark';
import { receiptTolerance } from '@/domain/receipt/reconcile';
import { currencyNameKey } from '@/features/currency/currency-labels';
import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  Button,
  Chip,
  Dialog,
  Divider,
  HelperText,
  Icon,
  IconButton,
  List,
  Modal,
  Portal,
  Surface,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { FadeIn, FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { useStateToast } from '@/components/use-state-toast';
import type { Category } from '@/domain/category/category';
import type { CategorySuggestion } from '@/domain/category/category-suggestion';
import type { CategoryGroup } from '@/domain/category/groups';
import { categoryPartsOf } from '@/domain/lines/category-parts';
import { categoryShares, invoiceCategory, userLineCategory, type DetectLine, type LineCategory } from '@/domain/lines/detector';
import { lineKey } from '@/domain/lines/normalize';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount, formatAmountForInput } from '@/domain/money/money';
import {
  draftFromUnread,
  emptyItemDraft,
  evaluateForm,
  formFromParsed,
  readItemDraft,
  type FormEvaluation,
  type FormField,
  type ItemDraft,
  type ReviewForm,
} from '@/domain/receipt/review-form';
import { splitUnreadRow } from '@/domain/receipt/parse-receipt';
import { MAX_SOURCE_PART } from '@/domain/receipt/receipt-input';
import { dateOptions, itemsNeedingAttention, newLineTotal, readyToSave, suggestFixes, type QuickFix } from '@/domain/receipt/review-help';
import type { RowOrigin } from '@/domain/receipt/types';
import type { AttachCandidate } from '@/domain/receipt-link/candidates';
import type { AttachChoice } from '@/domain/receipt-link/compare';
import type { ReceiptSourceBox } from '@/domain/transaction/transaction';
import { suggestionText } from '@/features/categories/suggestion-text';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { PreparedImage, ScanOutcome } from '@/services/receipt-scanner';
import { ReceiptLinkError, type LinkCandidateRow } from '@/services/receipt-link-service';
import { ReceiptSaveError } from '@/services/receipt-service';
import type { LineDetector } from '@/services/line-category-service';
import {
  useCategorySuggester,
  useGroupService,
  useLedgerService,
  useLineCategoryService,
  useReceiptLinkService,
  useReceiptServices,
  useReceiptMatchService,
} from '@/services/use-services';
import { useShoppingStore } from '@/stores/shopping-store';
import { useReceiptScanStore, type AttachTarget } from '@/stores/receipt-scan-store';
import { systemClock } from '@/utils/clock';

import { AlreadyLoggedCard, AttachChip, WhichIsRightDialog, whichIsRightQuestions, type WhichIsRightRequest } from './attach-parts';
import { categoryLabel } from './category-label';
import { ItemNameOffers } from '@/features/suggest/item-name-offers';
import { PayeeOffers } from '@/features/suggest/text-offers';
import { useEntryTexts } from '@/features/suggest/use-entry-texts';
import { usualWallet } from '@/domain/transaction/past-texts';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { LimitMeters } from '@/features/limits/limit-meter';
import { useLimitMeters } from '@/features/limits/use-limit-meters';

import { LineCategoriesPanel, ShopChips } from './line-categories';
import { RowCrop } from './row-crop';
import { useScanFlow } from './use-scan-flow';

const PREFERRED_CATEGORY = 'cat_groceries';
/** Up to this many lines are shown open; longer receipts fold the lines that read cleanly. */
const OPEN_ITEM_LIMIT = 8;
const SUGGEST_DELAY_MS = 300;
/** Screen margins, the gap and the Add button beside an unread row. */
const UNREAD_SIDE_SPACE = 136;
const UNDO_MS = 6000;

/** The place on the photo that covers all of a line's rows, or its first row when they are on two photos. */
function joinedOrigin(origins: readonly RowOrigin[]): RowOrigin | null {
  const first = origins[0];
  const last = origins[origins.length - 1];
  if (!first || !last || first.part !== last.part) return first ?? null;
  return {
    part: first.part,
    box: {
      left: Math.min(first.box.left, last.box.left),
      top: Math.min(first.box.top, last.box.top),
      right: Math.max(first.box.right, last.box.right),
      bottom: Math.max(first.box.bottom, last.box.bottom),
    },
  };
}

/**
 * Review of a scanned receipt. Shows progress while the photos are read, then the form.
 * The screen exists only while a scan is in progress or under review: once the scan ends
 * (saved, discarded, or the screen was opened without one) it closes itself.
 */
export function ReceiptReviewScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const flow = useScanFlow();
  const session = useReceiptScanStore((state) => state.session);
  const phase = useReceiptScanStore((state) => state.phase);
  const outcome = useReceiptScanStore((state) => state.outcome);
  const photoCount = useReceiptScanStore((state) => state.photoCount);
  const abandon = flow.abandon;

  useEffect(
    () => () => {
      // Leaving in any way other than saving drops the scan and its temporary photos.
      if (useReceiptScanStore.getState().phase !== 'idle') abandon();
    },
    [abandon],
  );

  useEffect(() => {
    if (phase !== 'idle') return;
    if (useReceiptScanStore.getState().consumeRetake()) router.replace('/receipt/capture');
    else if (router.canGoBack()) router.back();
    else router.replace('/scan');
  }, [phase, router]);

  if (phase === 'idle') return null;
  if (phase === 'processing' || !outcome) {
    return (
      <StateView
        loading
        testID="review-processing"
        title={t('review.processing')}
        body={t('review.processing.body', { n: formatCount(photoCount, language) })}
      />
    );
  }
  return <ReviewFormView key={session} outcome={outcome} />;
}

type Money = (minor: number) => string;

interface Editing {
  readonly draft: ItemDraft;
  readonly isNew: boolean;
}

interface UndoOffer {
  /** Counts up with each offer, so a second change gets a toast of its own. */
  readonly seq: number;
  readonly message: TranslationKey;
  readonly previous: ReviewForm;
}

function ReviewFormView({ outcome }: { outcome: ScanOutcome }) {
  const { t, language, moneyFormat } = useTranslation();
  const tolerance = receiptTolerance(moneyFormat.currency);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const flow = useScanFlow();
  const ledger = useLedgerService();
  const suggester = useCategorySuggester();
  const { receipts, newId } = useReceiptServices();
  const links = useReceiptLinkService();
  const parsed = outcome.candidate.parsed;
  // Attach mode (D-94): a scan started from an entry, or a candidate the user picked.
  const [startedFromEntry] = useState(() => useReceiptScanStore.getState().target !== null);
  const [target, setTarget] = useState<AttachTarget | null>(() => useReceiptScanStore.getState().target);
  const [candidates, setCandidates] = useState<readonly AttachCandidate<LinkCandidateRow>[]>([]);
  const [asking, setAsking] = useState<WhichIsRightRequest | null>(null);
  const [exactMatch, setExactMatch] = useState<LinkCandidateRow | null>(null);

  const today = useMemo(() => toLocalDate(systemClock()), []);
  const [ids] = useState(() => ({
    receiptId: newId(),
    transactionId: newId(),
    imageIds: outcome.images.map(() => newId()),
  }));
  const [form, setForm] = useState<ReviewForm>(() => formFromParsed(parsed, { today, categoryId: null, newId }));
  // Where each read line sits on its photo, by item id. Lines added by hand have none.
  const [sources, setSources] = useState<ReadonlyMap<string, RowOrigin>>(() => {
    const rows = outcome.candidate.rows;
    const map = new Map<string, RowOrigin>();
    form.items.forEach((item, index) => {
      const origin = joinedOrigin((parsed.itemRows[index] ?? []).flatMap((row) => rows[row]?.origin ?? []));
      if (origin) map.set(item.id, origin);
    });
    return map;
  });
  const [totalChecked, setTotalChecked] = useState(false);
  /** Unread rows the user turned into a line: the row's index by the new line's id. */
  const [addedRows, setAddedRows] = useState<ReadonlyMap<string, number>>(new Map());
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [suggestion, setSuggestion] = useState<CategorySuggestion | null>(null);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [viewing, setViewing] = useState<PreparedImage | null>(null);
  const [pickingDate, setPickingDate] = useState(false);
  const [showAllItems, setShowAllItems] = useState(form.items.length <= OPEN_ITEM_LIMIT);
  const [showAmounts, setShowAmounts] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmRetake, setConfirmRetake] = useState(false);
  const [undo, setUndo] = useState<UndoOffer | null>(null);
  const undoSeq = useRef(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<TranslationKey | null>(null);
  // Line categories (D-105 to D-109) and the shop reader (D-119).
  const lineService = useLineCategoryService();
  const itemMatch = useReceiptMatchService();
  const shoppingChanged = useShoppingStore((state) => state.changed);
  const groupService = useGroupService();
  const [detector, setDetector] = useState<LineDetector | null>(null);
  const [groups, setGroups] = useState<readonly CategoryGroup[]>([]);
  const [groupOf, setGroupOf] = useState<ReadonlyMap<string, string>>(new Map());
  /** Lines the user placed or confirmed, by item id. They win over the detector and are learned on save. */
  const [picks, setPicks] = useState<ReadonlyMap<string, LineCategory>>(new Map());
  const pastTexts = useEntryTexts('expense');
  const [namingShop, setNamingShop] = useState(false);
  const wallets = useWalletChoice('expense', { usualId: usualWallet(pastTexts.entries, form.merchant) });
  const [learnToast, setLearnToast] = useState<{ readonly lineId: string; readonly previous: LineCategory | undefined; readonly key: string; readonly categoryId: string } | null>(null);
  const [printedName, setPrintedName] = useState<string | null>(null);
  const merchantTouched = useRef(false);

  const evaluation = useMemo(() => evaluateForm(form, today, tolerance), [form, today, tolerance]);
  const attention = useMemo(() => itemsNeedingAttention(form, evaluation), [form, evaluation]);
  const otherMark = useMemo(() => foreignCurrencyMark(outcome.candidate.rawText, moneyFormat.currency), [outcome.candidate.rawText, moneyFormat.currency]);
  const dateWasRead = parsed.receiptDate !== null && form.date === parsed.receiptDate;
  // A total read from a damaged card slip stays marked until the user changes or confirms it.
  const totalUnsure = parsed.totalNeedsReview && !totalChecked;
  // A card machine's slip lists no items, so there is nothing for its total to add up with.
  const isSlip = parsed.kind === 'card_slip' && form.items.length === 0;
  const readiness = readyToSave(form, evaluation, {
    dateWasRead: parsed.receiptDate !== null,
    totalNeedsReview: totalUnsure,
  });
  const fixes = useMemo(() => suggestFixes(evaluation, tolerance), [evaluation, tolerance]);
  const money: Money = (minor) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  const count = (value: number) => formatCount(value, language);
  const amountsInvalid = (['subtotal', 'tax', 'discount', 'rounding'] as const).some((field) => evaluation.errors.has(field));

  useEffect(() => {
    let cancelled = false;
    ledger.listExpenseCategories().then(
      (loaded) => {
        if (cancelled) return;
        setCategories(loaded);
        const preferred = loaded.find((category) => category.id === PREFERRED_CATEGORY) ?? loaded[0];
        setForm((current) => (current.categoryId === null && preferred ? { ...current, categoryId: preferred.id } : current));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([lineService.prepare(), groupService.listGroups(), groupService.categoryGroups()]).then(
      ([loaded, loadedGroups, map]) => {
        if (cancelled) return;
        setDetector(loaded);
        // A shop known by memory or the shop list fills the field once, unless the user typed one (D-119).
        const read = loaded.readShop(outcome.candidate.rawText, parsed.merchant);
        const known = read.source === 'memory' || read.source === 'list' ? read.merchant : null;
        if (known !== null && !merchantTouched.current) {
          setForm((current) => (current.merchant.trim() === (parsed.merchant ?? '').trim() ? { ...current, merchant: known } : current));
        }
        setGroups(loadedGroups);
        setGroupOf(map);
      },
      // Without it the review works as before: one category for the whole receipt.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [lineService, groupService, outcome.candidate.rawText, parsed.merchant]);

  const shop = useMemo(
    () => (detector === null ? null : detector.readShop(outcome.candidate.rawText, parsed.merchant)),
    [detector, outcome.candidate.rawText, parsed.merchant],
  );

  const detectLines: readonly DetectLine[] = useMemo(
    () => evaluation.items.map((item) => ({ id: item.id, name: item.name, totalMinor: item.totalMinor })),
    [evaluation.items],
  );
  const detected = useMemo(
    () =>
      detector === null
        ? new Map<string, LineCategory>()
        : detector.detect(detectLines, { shopType: shop?.shopType ?? null, fallbackCategoryId: form.categoryId ?? 'cat_other' }),
    [detector, detectLines, shop, form.categoryId],
  );
  const placed = useMemo(() => {
    const merged = new Map(detected);
    for (const [id, pick] of picks) if (merged.has(id)) merged.set(id, pick);
    return merged;
  }, [detected, picks]);
  const shares = useMemo(() => categoryShares(detectLines, placed), [detectLines, placed]);

  // Category from how this shop was filed before (and the words in its name), as on the entry form.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      suggester.suggest({ type: 'expense', merchant: form.merchant, description: '' }).then(
        (found) => {
          if (cancelled) return;
          const best = found[0] ?? null;
          setSuggestion(best);
          // The receipt's category itself is chosen below, items first (D-120).
        },
        () => undefined,
      );
    }, SUGGEST_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.merchant, suggester]);

  // One category for the receipt (D-120): what the items say, then how this shop is usually
  // filed, then the shop type, until the user picks one. Attach mode keeps the entry's (D-94).
  const invoice =
    detector === null || target !== null
      ? null
      : invoiceCategory({
          shares,
          usualAtShop: suggestion !== null && suggestion.confidence === 'high' ? suggestion.categoryId : null,
          shopType: shop?.shopType ?? null,
          allowed: detector.allowed,
        });
  const receiptCategoryId = categoryTouched ? form.categoryId : (invoice?.categoryId ?? form.categoryId);

  // What this receipt will count under each category once saved (D-270).
  const { meters, labelOf } = useLimitMeters({
    date: evaluation.errors.has('date') ? null : form.date,
    parts:
      target !== null || receiptCategoryId === null || evaluation.totalMinor === null
        ? null
        : categoryPartsOf(evaluation.totalMinor, receiptCategoryId, {
            lines: detectLines.map((line) => {
              const place = placed.get(line.id);
              return { categoryId: place?.categoryId ?? null, band: place?.band ?? null, totalMinor: line.totalMinor };
            }),
            taxMinor: evaluation.taxMinor,
            discountMinor: evaluation.discountMinor,
            roundingMinor: evaluation.roundingMinor,
            totalMinor: evaluation.totalMinor,
          }),
  });

  const pickLine = (lineId: string, categoryId: string) => {
    const previous = picks.get(lineId);
    const current = placed.get(lineId);
    const line = detectLines.find((entry) => entry.id === lineId);
    const next = new Map(picks);
    next.set(lineId, userLineCategory(categoryId, current?.categoryId === categoryId ? current.itemKind : null));
    setPicks(next);
    const key = line === undefined ? null : lineKey(line.name);
    if (key !== null && current?.categoryId !== categoryId) setLearnToast({ lineId, previous, key, categoryId });
  };
  const confirmLine = (lineId: string) => {
    const current = placed.get(lineId);
    if (current !== undefined) setPicks(new Map(picks).set(lineId, userLineCategory(current.categoryId, current.itemKind)));
  };
  const undoLearn = () => {
    if (learnToast === null) return;
    const next = new Map(picks);
    if (learnToast.previous === undefined) next.delete(learnToast.lineId);
    else next.set(learnToast.lineId, learnToast.previous);
    setPicks(next);
    setLearnToast(null);
  };

  /** After a save: remember the lines the user placed and the shop's ids (D-108, D-119). Never blocks. */
  const learnAfterSave = () => {
    const taught = evaluation.items.flatMap((item) => {
      const pick = picks.get(item.id);
      return pick === undefined ? [] : [{ name: item.name, categoryId: pick.categoryId, itemKind: pick.itemKind }];
    });
    // Lines with a known name become purchases of their item; the rest wait on the match screen (D-224).
    itemMatch.matchSure(ids.receiptId).then(shoppingChanged, () => undefined);
    if (taught.length > 0) lineService.learn(taught).catch(() => undefined);
    const merchant = form.merchant.trim();
    if (shop !== null && merchant.length > 0 && shop.source !== 'memory') {
      lineService.rememberShop({ merchant, ids: shop.ids, printedName }).catch(() => undefined);
    }
  };

  // "Already logged this?" before the tap, not after it (D-94). Not in attach mode.
  const checkTotal = evaluation.errors.has('date') ? null : evaluation.totalMinor;
  useEffect(() => {
    let cancelled = false;
    // Without a total, or in attach mode, the card is hidden where it is rendered.
    if (checkTotal === null || target !== null) return;
    const timer = setTimeout(() => {
      links.findCandidates({ receiptDate: form.date, totalMinor: checkTotal, merchant: form.merchant }).then(
        (found) => {
          if (!cancelled) setCandidates(found);
        },
        () => undefined,
      );
    }, SUGGEST_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.date, form.merchant, checkTotal, links, target]);

  const candidateTitle = (row: LinkCandidateRow) =>
    row.merchant ?? (row.categoryName === null ? t('transactions.uncategorized') : categoryLabel({ id: row.categoryId, name: row.categoryName, isDefault: row.categoryIsDefault }, t, row.categoryName));

  /** Turns a candidate into the attach target, with what its receipts already cover. */
  const targetFrom = async (row: LinkCandidateRow): Promise<AttachTarget> => {
    const held = row.receiptCount > 0 ? await links.listForEntry(row.id) : [];
    return {
      transactionId: row.id,
      expectedUpdatedAt: row.updatedAt,
      title: candidateTitle(row),
      amountMinor: row.amountMinor,
      transactionDate: row.transactionDate,
      merchant: row.merchant,
      coveredMinor: held.reduce((sum, receipt) => sum + (receipt.typed ? 0 : receipt.coveredMinor), 0),
      receiptCount: row.receiptCount,
      locked: row.source === 'receipt',
    };
  };

  const pickCandidate = (row: LinkCandidateRow) => {
    setSaveError(null);
    targetFrom(row).then(setTarget, () => setSaveError('review.error.save'));
  };

  // A scanned receipt is always worth a question before it is thrown away. Saving and
  // discarding end the scan, which unmounts this form and so lifts the block.
  usePreventRemove(true, () => setConfirmDiscard(true));

  const set = (patch: Partial<ReviewForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaveError(null);
  };

  /** A change the user can take back from the snackbar: removing a line or applying a fix. */
  const change = (next: ReviewForm, message: TranslationKey) => {
    undoSeq.current += 1;
    setUndo({ seq: undoSeq.current, message, previous: form });
    setForm(next);
    setSaveError(null);
  };

  const discard = () => {
    setConfirmDiscard(false);
    flow.abandon();
  };

  /** The lines with where each was read (D-100): photo number from 1, box in fractions. */
  const itemsWithSources = () =>
    evaluation.items.map((item) => {
      const line = placed.get(item.id);
      return {
        ...item,
        ...sourceFields(sources.get(item.id), outcome.images),
        ...(line === undefined
          ? {}
          : { categoryId: line.categoryId, itemKind: line.itemKind, categorySource: line.source, categoryBand: line.band }),
      };
    });

  const receiptFields = (totalMinor: number) => ({
    receiptId: ids.receiptId,
    merchant: form.merchant,
    receiptDate: form.date,
    items: itemsWithSources(),
    subtotalMinor: evaluation.subtotalMinor,
    taxMinor: evaluation.taxMinor,
    discountMinor: evaluation.discountMinor,
    roundingMinor: evaluation.roundingMinor,
    totalMinor,
    ocrStatus: outcome.failure === 'none' ? ('completed' as const) : ('failed' as const),
    rawOcrText: outcome.candidate.rawText.length > 0 ? outcome.candidate.rawText : null,
    images: outcome.images.map((image, index) => ({
      id: ids.imageIds[index] ?? newId(),
      uri: image.uri,
      width: image.width,
      height: image.height,
    })),
  });

  /** Attach: ask "Which is right?" once when anything differs, otherwise attach at once (D-95). */
  const startAttach = (to: AttachTarget) => {
    setExactMatch(null);
    if (!evaluation.canSave || evaluation.totalMinor === null) {
      setSaveError('review.error.INVALID_INPUT');
      return;
    }
    const merchant = form.merchant.trim();
    const request: WhichIsRightRequest = {
      target: to,
      receiptTotalMinor: evaluation.totalMinor,
      receiptDate: form.date,
      receiptMerchant: merchant.length > 0 ? merchant : null,
    };
    const questions = whichIsRightQuestions(request);
    if (questions.amount || questions.date || questions.merchant) setAsking(request);
    else void attach(to, { amount: 'receipts', date: 'receipt' }, false);
  };

  const attach = async (to: AttachTarget, choice: AttachChoice, useReceiptMerchant: boolean) => {
    setAsking(null);
    if (evaluation.totalMinor === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await receipts.attach({
        ...receiptFields(evaluation.totalMinor),
        entryId: to.transactionId,
        expectedUpdatedAt: to.expectedUpdatedAt,
        choice,
        useReceiptMerchant,
      });
      learnAfterSave();
      useReceiptScanStore
        .getState()
        .finishAttached(result.undoGroupId === null ? null : { transactionId: to.transactionId, title: to.title, undoGroupId: result.undoGroupId });
    } catch (error) {
      setSaveError(
        error instanceof ReceiptLinkError
          ? `attach.error.${error.code}`
          : error instanceof ReceiptSaveError
            ? `review.error.${error.code}`
            : 'review.error.save',
      );
    } finally {
      setSaving(false);
    }
  };

  const save = async (duplicateAccepted: boolean) => {
    setExactMatch(null);
    if (target !== null) {
      startAttach(target);
      return;
    }
    if (!evaluation.canSave || evaluation.totalMinor === null || receiptCategoryId === null) {
      setSaveError('review.error.INVALID_INPUT');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      // Fallback for a card the user did not look at: the same date and amount is asked once (D-94).
      if (!duplicateAccepted) {
        const found = await links.findCandidates({ receiptDate: form.date, totalMinor: evaluation.totalMinor, merchant: form.merchant });
        const exact = found.find((candidate) => candidate.exact);
        if (exact) {
          setExactMatch(exact.entry);
          return;
        }
      }
      const result = await receipts.save({
        ...receiptFields(evaluation.totalMinor),
        transactionId: ids.transactionId,
        categoryId: receiptCategoryId,
        moneyPlaceId: wallets.value,
      });
      learnAfterSave();
      // Only now is the expense on the ledger. Ending the scan closes this screen; the screen
      // underneath offers Undo.
      useReceiptScanStore
        .getState()
        .finishSaved(
          result.savedAt === null ? null : { transactionId: result.transactionId, totalMinor: evaluation.totalMinor, savedAt: result.savedAt, matchReceiptId: evaluation.items.length > 0 ? ids.receiptId : null },
        );
    } catch (error) {
      setSaveError(error instanceof ReceiptSaveError ? `review.error.${error.code}` : 'review.error.save');
    } finally {
      setSaving(false);
    }
  };

  const commitItem = (draft: ItemDraft, isNew: boolean): ReviewForm => {
    const { totalSuggested: _checked, ...values } = draft;
    const reviewed: ItemDraft = { ...values, needsReview: false };
    const items = isNew ? [...form.items, reviewed] : form.items.map((item) => (item.id === draft.id ? reviewed : item));
    const next = { ...form, items };
    set({ items });
    return next;
  };

  const removeItem = (id: string) => {
    change({ ...form, items: form.items.filter((item) => item.id !== id) }, 'review.undo.removed');
    setEditing(null);
  };

  const applyFix = (fix: QuickFix) => {
    switch (fix.kind) {
      case 'remove_line':
        change({ ...form, items: form.items.filter((item) => item.id !== fix.itemId) }, 'review.undo.removed');
        return;
      case 'use_product':
        change(
          {
            ...form,
            items: form.items.map((item) =>
              item.id === fix.itemId ? { ...item, total: formatAmountForInput(fix.toMinor), needsReview: false } : item,
            ),
          },
          'review.undo.fixed',
        );
        return;
      case 'add_line':
        // The amount is known; the name only the user can read off the paper.
        setEditing({ draft: { ...emptyItemDraft(newId()), total: formatAmountForInput(fix.amountMinor) }, isNew: true });
        return;
      default: {
        const unreachable: never = fix;
        return unreachable;
      }
    }
  };

  /** Saves the line being edited, then opens the next one that needs a look, if any. */
  const nextFlagged = (draft: ItemDraft) => {
    const next = commitItem(draft, false);
    const remaining = itemsNeedingAttention(next, evaluateForm(next, today, tolerance)).filter((item) => item.id !== draft.id);
    const after = remaining.find((item) => next.items.indexOf(item) > next.items.findIndex((entry) => entry.id === draft.id)) ?? remaining[0];
    setEditing(after ? { draft: after, isNew: false } : null);
  };

  const failureKey: TranslationKey | null =
    outcome.failure === 'no_text'
      ? 'review.failure.no_text'
      : outcome.failure === 'error'
        ? 'review.failure.error'
        : outcome.failure === 'unavailable'
          ? 'scan.unavailable'
          : null;
  const dateUntouched = parsed.receiptDate === null && outcome.failure === 'none' && form.date === today;
  const selectedCategory = categories.find((category) => category.id === receiptCategoryId);
  const suggestedCategory = suggestion ? categories.find((category) => category.id === suggestion.categoryId) : undefined;
  // The chosen category first, then the suggestion, then the rest in the user's order.
  const orderedCategories = [
    ...(selectedCategory ? [selectedCategory] : []),
    ...(suggestedCategory && suggestedCategory !== selectedCategory ? [suggestedCategory] : []),
    ...categories.filter((category) => category !== selectedCategory && category !== suggestedCategory),
  ];
  const cleanCount = form.items.length - attention.length;
  const imageFor = (origin: RowOrigin | undefined) => (origin ? outcome.images[origin.part] : undefined);
  const addedIndexes = new Set(form.items.flatMap((item) => addedRows.get(item.id) ?? []));
  const unread = parsed.unreadRows
    .map((text, index) => ({ text, index, origin: outcome.candidate.rows[parsed.unreadRowIndexes[index] ?? -1]?.origin }))
    .filter(({ index }) => !addedIndexes.has(index));
  const unreadCropWidth = screenWidth - UNREAD_SIDE_SPACE;
  const addUnread = (index: number, text: string, origin: RowOrigin | undefined) => {
    const id = newId();
    if (origin) setSources((current) => new Map(current).set(id, origin));
    setAddedRows((current) => new Map(current).set(id, index));
    setEditing({ draft: draftFromUnread(splitUnreadRow(text), id), isNew: true });
  };
  const editingSource = editing ? sources.get(editing.draft.id) : undefined;
  const editingImage = imageFor(editingSource);
  const saveHint: TranslationKey | null =
    evaluation.errors.has('total')
      ? 'review.save.needsTotal'
      : evaluation.invalidItemIds.size > 0
        ? 'review.save.needsLines'
        : evaluation.errors.size > 0
          ? 'review.error.INVALID_INPUT'
          : null;
  const amountsLine = [
    evaluation.subtotalMinor !== null ? `${t('review.subtotal')} ${money(evaluation.subtotalMinor)}` : null,
    evaluation.taxMinor !== null ? `${t('review.tax')} ${money(evaluation.taxMinor)}` : null,
    evaluation.discountMinor !== null ? `${t('review.discount')} ${money(evaluation.discountMinor)}` : null,
    evaluation.roundingMinor !== null ? `${t('review.rounding')} ${money(evaluation.roundingMinor)}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');

  const itemRow = (item: ItemDraft, index: number) => (
    <View key={item.id}>
      {index > 0 ? <Divider /> : null}
      <ItemRow
        item={item}
        invalid={evaluation.invalidItemIds.has(item.id)}
        hasSource={imageFor(sources.get(item.id)) !== undefined}
        money={money}
        onPress={() => setEditing({ draft: item, isNew: false })}
      />
    </View>
  );

  const learnedCategory = learnToast === null ? undefined : categories.find((entry) => entry.id === learnToast.categoryId);
  useStateToast(
    learnToast === null || undo !== null
      ? null
      : {
          key: `${learnToast.lineId}:${learnToast.categoryId}`,
          message: t('lines.learned', { key: learnToast.key, category: learnedCategory ? categoryLabel(learnedCategory, t, learnedCategory.name) : '' }),
          tone: 'neutral',
          duration: UNDO_MS,
          testID: 'review-learned',
          action: { label: t('undo.action'), testID: 'review-learned-undo', onPress: undoLearn },
        },
    () => setLearnToast(null),
  );
  useStateToast(
    undo === null
      ? null
      : {
          key: undo.seq,
          message: t(undo.message),
          tone: 'neutral',
          duration: UNDO_MS,
          testID: 'review-undo',
          action: {
            label: t('undo.action'),
            testID: 'review-undo-action',
            onPress: () => {
              setForm(undo.previous);
              setUndo(null);
            },
          },
        },
    () => setUndo(null),
  );

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="review-screen">
        {failureKey ? <Notice icon="alert-circle-outline" tone="error" title={t(failureKey)} testID="review-failure" /> : null}
        {target ? <AttachChip target={target} money={money} onClear={startedFromEntry ? null : () => setTarget(null)} /> : null}

        <MotionView entering={FadeInDown.duration(280).reduceMotion(ReduceMotion.System)}>
          <Surface mode="flat" elevation={1} style={styles.summary} testID="review-summary">
            <AmountInput
              label={t('review.total')}
              field="total"
              value={form.total}
              evaluation={evaluation}
              prominent
              onChange={(total) => {
                setTotalChecked(true);
                set({ total });
              }}
            />
            {totalUnsure ? (
              <View style={styles.totalCheck} testID="review-total-check">
                <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.error }]}>
                  {t('review.total.unsure')}
                </Text>
                <Button compact testID="review-total-confirm" onPress={() => setTotalChecked(true)}>
                  {t('review.total.confirm')}
                </Button>
              </View>
            ) : null}
            {isSlip && evaluation.totalMinor !== null ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="review-card-slip">
                {t('review.cardSlip')}
              </Text>
            ) : failureKey ? null : (
              <ReconcileLine evaluation={evaluation} money={money} ready={readiness.ready} />
            )}

            <TextInput
              mode="outlined"
              dense
              label={t('review.merchant')}
              value={form.merchant}
              maxLength={120}
              testID="review-merchant"
              onChangeText={(merchant) => {
                merchantTouched.current = true;
                set({ merchant });
              }}
              onFocus={() => setNamingShop(true)}
            />
            {namingShop ? (
              <PayeeOffers
                history={pastTexts}
                text={form.merchant}
                testID="review-merchant-offers"
                onPick={(merchant) => {
                  merchantTouched.current = true;
                  set({ merchant });
                }}
              />
            ) : null}
            {shop !== null && (shop.source === 'header' || shop.source === 'none') ? (
              <ShopChips
                chips={shop.chips}
                current={form.merchant}
                onPick={(name) => {
                  merchantTouched.current = true;
                  setPrintedName(name);
                  set({ merchant: name });
                }}
              />
            ) : null}

            <View style={styles.field}>
              <Text variant="labelLarge">{t('review.date.label')}</Text>
              <View style={styles.wrapRow}>
                {dateOptions(parsed.receiptDate, today).map((option) => {
                  const selected = form.date === option.date;
                  return (
                    <SelectChip
                      key={option.kind}
                      icon={selected ? 'check' : option.kind === 'receipt' ? 'receipt-text-outline' : 'calendar'}
                      selected={selected}
                      mode={selected ? 'flat' : 'outlined'}
                      accessibilityState={{ selected }}
                      testID={`review-date-${option.kind}`}
                      onPress={() => set({ date: option.date })}>
                      {option.kind === 'receipt' ? formatDate(option.date, language) : t(`review.date.${option.kind}`)}
                    </SelectChip>
                  );
                })}
                <Chip icon="calendar-search" mode="outlined" testID="review-date-pick" onPress={() => setPickingDate(true)}>
                  {t('review.date.pick')}
                </Chip>
              </View>
              {evaluation.errors.has('date') ? (
                <HelperText type="error" testID="review-date-error">
                  {t('review.date.invalid')}
                </HelperText>
              ) : dateUntouched ? (
                <HelperText type="info" testID="review-date-not-found">
                  {t('review.date.notFound')}
                </HelperText>
              ) : (
                <HelperText type="info" testID="review-date">
                  {dateWasRead ? t('review.date.read', { date: formatDate(form.date, language) }) : formatDate(form.date, language)}
                </HelperText>
              )}
            </View>

            {target ? (
              <HelperText type="info" testID="review-attach-category">
                {t('attach.categoryKept')}
              </HelperText>
            ) : (
            <View style={styles.field}>
              <Text variant="labelLarge">{t('review.category')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {orderedCategories.map((category) => {
                  const selected = receiptCategoryId === category.id;
                  return (
                    <SelectChip
                      key={category.id}
                      // The check mark, not the colour, is what marks the chosen category.
                      icon={selected ? 'check' : category.icon}
                      mode={selected ? 'flat' : 'outlined'}
                      selected={selected}
                      accessibilityState={{ selected }}
                      testID={`review-category-${category.id}`}
                      onPress={() => {
                        setCategoryTouched(true);
                        set({ categoryId: category.id });
                      }}>
                      {categoryLabel(category, t, category.name)}
                    </SelectChip>
                  );
                })}
              </ScrollView>
              {suggestion && suggestedCategory ? (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="review-category-reason">
                  {suggestionText(suggestion, categoryLabel(suggestedCategory, t, suggestedCategory.name), form.merchant.trim(), t, language)}
                </Text>
              ) : null}
            </View>
            )}
            {target === null ? <WalletPicker line label={t('wallet.paidFrom')} wallets={wallets} testID="review-wallet" /> : null}
          </Surface>
        </MotionView>

        {target === null && checkTotal !== null ? (
          <AlreadyLoggedCard candidates={candidates} money={money} titleOf={candidateTitle} onPick={pickCandidate} />
        ) : null}

        <LineCategoriesPanel
          lines={detectLines}
          placed={placed}
          shares={shares}
          categories={categories}
          groups={groups}
          groupOf={groupOf}
          money={money}
          onPick={pickLine}
          onConfirm={confirmLine}
        />

        <LimitMeters meters={meters} labelOf={labelOf} money={money} />

        {outcome.candidate.joins
          .filter((join) => join.status !== 'matched')
          .map((join) => (
            <Notice
              key={`${join.upperPart}-${join.lowerPart}`}
              icon="link-variant-off"
              tone={join.status === 'no_overlap' ? 'error' : 'info'}
              testID={`review-join-${join.status}`}
              title={t(join.status === 'no_overlap' ? 'review.join.no_overlap' : 'review.join.contained', {
                a: count(join.upperPart),
                b: count(join.lowerPart),
              })}
            />
          ))}

        {otherMark !== null ? (
          <Notice
            icon="cash-remove"
            tone="info"
            testID="review-other-currency"
            title={t('currency.receipt.mark', { mark: otherMark, currency: t(currencyNameKey(moneyFormat.currency)) })}
          />
        ) : null}

        {parsed.otherScriptRows > 0 ? (
          <Notice icon="translate" tone="info" testID="review-other-script" title={t('review.otherScript', { n: count(parsed.otherScriptRows) })} />
        ) : null}

        {fixes.length > 0 ? (
          <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.section} testID="review-fixes">
            <Text variant="titleSmall">{t('review.fixes.title')}</Text>
            {fixes.map((fix) => (
              <FixButton key={fix.kind === 'add_line' ? 'add' : `${fix.kind}-${fix.itemId}`} fix={fix} form={form} money={money} onApply={() => applyFix(fix)} />
            ))}
          </MotionView>
        ) : null}

        {attention.length > 0 ? (
          <View style={styles.section}>
            <Text variant="titleSmall" testID="review-attention">
              {t('review.attention', { n: count(attention.length) })}
            </Text>
            <Surface mode="flat" elevation={1} style={styles.items}>
              {attention.map(itemRow)}
            </Surface>
          </View>
        ) : null}

        <View style={styles.section}>
          <TouchableRipple
            accessibilityRole="button"
            accessibilityState={{ expanded: showAllItems }}
            testID="review-items-toggle"
            onPress={() => setShowAllItems((value) => !value)}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <Text variant="titleSmall" testID="review-item-count">
                  {attention.length > 0 && cleanCount > 0
                    ? t('review.items.clean', { n: count(cleanCount) })
                    : t('review.items', { n: count(form.items.length) })}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="review-items-sum">
                  {t('review.items.sum', { sum: money(evaluation.reconcile.itemsSumMinor) })}
                </Text>
              </View>
              <Icon source={showAllItems ? 'chevron-up' : 'chevron-down'} size={24} />
            </View>
          </TouchableRipple>
          {showAllItems ? (
            form.items.length === 0 ? (
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {t('review.items.empty')}
              </Text>
            ) : (
              <Surface mode="flat" elevation={1} style={styles.items}>
                {form.items.filter((item) => attention.length === 0 || !attention.includes(item)).map(itemRow)}
              </Surface>
            )
          ) : null}
          <Button
            mode="text"
            icon="plus"
            style={styles.addItem}
            testID="review-add-item"
            onPress={() => setEditing({ draft: emptyItemDraft(newId()), isNew: true })}>
            {t('review.items.add')}
          </Button>
        </View>

        <View style={styles.section}>
          <TouchableRipple
            accessibilityRole="button"
            accessibilityState={{ expanded: showAmounts || amountsInvalid }}
            testID="review-amounts-toggle"
            onPress={() => setShowAmounts((value) => !value)}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <Text variant="titleSmall">{t('review.amounts')}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {amountsLine.length > 0 ? amountsLine : t('review.amounts.none')}
                </Text>
              </View>
              <Icon source={showAmounts || amountsInvalid ? 'chevron-up' : 'chevron-down'} size={24} />
            </View>
          </TouchableRipple>
          {showAmounts || amountsInvalid ? (
            <>
              <AmountInput label={t('review.subtotal')} field="subtotal" value={form.subtotal} evaluation={evaluation} onChange={(subtotal) => set({ subtotal })} />
              <AmountInput label={t('review.tax')} field="tax" value={form.tax} evaluation={evaluation} onChange={(tax) => set({ tax })} />
              <AmountInput label={t('review.discount')} field="discount" value={form.discount} evaluation={evaluation} onChange={(discount) => set({ discount })} />
              <AmountInput label={t('review.rounding')} field="rounding" value={form.rounding} evaluation={evaluation} signed onChange={(rounding) => set({ rounding })} />
            </>
          ) : null}
        </View>

        {unread.length > 0 ? (
          <View style={styles.section}>
            <Text variant="titleSmall" testID="review-unread">
              {t('review.unread', { n: count(unread.length) })}
            </Text>
            {unread.map(({ text, index, origin }) => {
              const image = imageFor(origin);
              return (
                <View key={`${index}-${text}`} style={styles.unreadRow}>
                  <View style={styles.unreadText}>
                    {image && origin ? <RowCrop image={image} box={origin.box} width={unreadCropWidth} outline={theme.colors.primary} /> : null}
                    <Text variant="bodySmall" style={styles.mono} selectable>
                      {text}
                    </Text>
                  </View>
                  <Button compact icon="plus" testID={`review-unread-add-${index}`} onPress={() => addUnread(index, text, origin)}>
                    {t('review.unread.add')}
                  </Button>
                </View>
              );
            })}
          </View>
        ) : null}

        {outcome.images.length > 0 ? (
          <View style={styles.section}>
            <Text variant="titleSmall">{t('review.photos', { n: count(outcome.images.length) })}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
              {outcome.images.map((image, index) => (
                <TouchableRipple
                  key={image.uri}
                  borderless
                  style={styles.thumbnail}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t('review.photo.label', { n: count(index + 1) })}
                  onPress={() => setViewing(image)}>
                  <Image source={{ uri: image.uri }} style={styles.thumbnailImage} accessibilityIgnoresInvertColors />
                </TouchableRipple>
              ))}
            </ScrollView>
            <Button mode="outlined" icon="camera-retake" style={styles.retake} disabled={saving} testID="review-retake-photos" onPress={() => setConfirmRetake(true)}>
              {t('review.retake')}
            </Button>
          </View>
        ) : null}

        {outcome.candidate.rawText.length > 0 ? (
          <List.Accordion title={t('review.rawText')} left={(props) => <List.Icon {...props} icon="text-box-outline" />} testID="review-raw-text">
            <Text variant="bodySmall" style={[styles.mono, styles.rawText]} selectable>
              {outcome.candidate.rawText}
            </Text>
          </List.Accordion>
        ) : null}
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <HelperText type={saveError ? 'error' : 'info'} visible={saveError !== null || saveHint !== null} testID="review-save-error">
          {saveError ? t(saveError) : saveHint ? t(saveHint) : ''}
        </HelperText>
        <View style={styles.footerActions}>
          <Button mode="text" disabled={saving} testID="review-discard" onPress={() => setConfirmDiscard(true)}>
            {t('review.discard')}
          </Button>
          <IconButton
            hitSlop={8}
            icon="camera-retake"
            disabled={saving}
            accessibilityLabel={t('review.retake')}
            testID="review-retake"
            onPress={() => setConfirmRetake(true)}
          />
          <ActionButton
            kind="leave"
            mode="contained"
            icon={target ? 'paperclip' : readiness.ready ? 'check-all' : 'content-save'}
            style={styles.flex}
            contentStyle={styles.saveContent}
            label={t(target ? 'attach.save' : readiness.ready ? 'review.save.ready' : 'review.save')}
            busyLabel={t('action.saving')}
            failedLabel={t('action.saveFailed')}
            reason={saveError ? t(saveError) : undefined}
            status={saving ? 'busy' : saveError ? 'failed' : 'idle'}
            disabled={!evaluation.canSave}
            testID="review-save"
            onPress={() => void save(false)}
          />
        </View>
      </Surface>

      <DatePicker
        visible={pickingDate}
        value={form.date}
        max={today}
        onDismiss={() => setPickingDate(false)}
        onPick={(date) => {
          setPickingDate(false);
          set({ date });
        }}
      />

      <Portal>
        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>{t('review.discard.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('review.discard.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>{t('review.discard.keep')}</Button>
            <Button textColor={theme.colors.error} testID="review-discard-confirm" onPress={discard}>
              {t('review.discard')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={confirmRetake} onDismiss={() => setConfirmRetake(false)}>
          <Dialog.Title>{t('review.retake.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('review.discard.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmRetake(false)}>{t('review.discard.keep')}</Button>
            <Button
              testID="review-retake-confirm"
              onPress={() => {
                setConfirmRetake(false);
                flow.retake();
              }}>
              {t('review.retake')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={exactMatch !== null} onDismiss={() => setExactMatch(null)}>
          <Dialog.Title>{t('review.duplicate.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" testID="review-duplicate">
              {t('review.duplicate.body', {
                amount: evaluation.totalMinor === null ? '' : money(evaluation.totalMinor),
                date: formatDate(form.date, language),
              })}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button testID="review-duplicate-save" onPress={() => void save(true)}>
              {t('review.duplicate.save')}
            </Button>
            <Button
              mode="contained"
              testID="review-duplicate-attach"
              onPress={() => {
                const row = exactMatch;
                setExactMatch(null);
                if (row) targetFrom(row).then(startAttach, () => setSaveError('review.error.save'));
              }}>
              {t('review.duplicate.attach')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {asking ? (
          <WhichIsRightDialog
            request={asking}
            money={money}
            onDismiss={() => setAsking(null)}
            onConfirm={(choice, useMerchant) => void attach(asking.target, choice, useMerchant)}
          />
        ) : null}

        {editing ? (
          <ItemSheet
            key={editing.draft.id}
            initial={editing.draft}
            isNew={editing.isNew}
            crop={editingImage && editingSource ? { image: editingImage, origin: editingSource } : null}
            cropWidth={screenWidth - 32}
            hasNext={!editing.isNew && attention.some((item) => item.id !== editing.draft.id)}
            onCancel={() => setEditing(null)}
            onDone={(draft) => {
              commitItem(draft, editing.isNew);
              setEditing(null);
            }}
            onNext={nextFlagged}
            onRemove={() => removeItem(editing.draft.id)}
          />
        ) : null}

        <PhotoViewer image={viewing} onClose={() => setViewing(null)} />
      </Portal>

    </KeyboardScreen>
  );
}

function Notice({
  icon,
  tone,
  title,
  lines = [],
  testID,
}: {
  icon: string;
  tone: 'ok' | 'error' | 'info';
  title: string;
  lines?: readonly string[];
  testID?: string;
}) {
  const theme = useTheme();
  const palette = {
    ok: { background: theme.colors.primaryContainer, text: theme.colors.onPrimaryContainer },
    error: { background: theme.colors.errorContainer, text: theme.colors.onErrorContainer },
    info: { background: theme.colors.surfaceVariant, text: theme.colors.onSurfaceVariant },
  }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: palette.background }]} accessibilityLiveRegion="polite" testID={testID}>
      <Icon source={icon} size={22} color={palette.text} />
      <View style={styles.flex}>
        <Text variant="titleSmall" style={{ color: palette.text }}>
          {title}
        </Text>
        {lines.map((line) => (
          <Text key={line} variant="bodySmall" style={{ color: palette.text }}>
            {line}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Says whether the receipt's numbers agree, with the figures. It never changes one by itself. */
function ReconcileLine({ evaluation, money, ready }: { evaluation: FormEvaluation; money: Money; ready: boolean }) {
  const { t } = useTranslation();
  const { reconcile } = evaluation;

  if (reconcile.status === 'incomplete') {
    return (
      <Notice
        icon="information-outline"
        tone="info"
        testID="review-status-incomplete"
        title={t('review.status.incomplete')}
        lines={[t('review.status.incomplete.body')]}
      />
    );
  }
  if (reconcile.status === 'matched') {
    const rule = reconcile.total.rule === 'tax_included' ? 'review.status.matched.tax_included' : 'review.status.matched.tax_added';
    return (
      <Notice
        icon={ready ? 'check-decagram' : 'check-circle-outline'}
        tone="ok"
        testID="review-status-matched"
        title={t(ready ? 'review.status.ready' : 'review.status.matched')}
        lines={[t(rule)]}
      />
    );
  }

  const lines: string[] = [];
  if (reconcile.items.status === 'mismatch' && evaluation.subtotalMinor !== null) {
    lines.push(
      t(reconcile.items.differenceMinor < 0 ? 'review.items.missing' : 'review.items.extra', {
        sum: money(reconcile.itemsSumMinor),
        subtotal: money(evaluation.subtotalMinor),
        difference: money(Math.abs(reconcile.items.differenceMinor)),
      }),
    );
  }
  if (reconcile.total.status === 'mismatch' && reconcile.total.expectedMinor !== null && evaluation.totalMinor !== null) {
    lines.push(t('review.total.mismatch', { expected: money(reconcile.total.expectedMinor), total: money(evaluation.totalMinor) }));
  }
  return <Notice icon="alert-outline" tone="error" testID="review-status-mismatch" title={t('review.status.mismatch')} lines={lines} />;
}

function FixButton({ fix, form, money, onApply }: { fix: QuickFix; form: ReviewForm; money: Money; onApply: () => void }) {
  const { t } = useTranslation();
  const name = (id: string) => form.items.find((item) => item.id === id)?.name.trim() || '—';
  const label =
    fix.kind === 'remove_line'
      ? t(fix.repeated ? 'review.fix.removeRepeat' : 'review.fix.remove', { name: name(fix.itemId), amount: money(fix.amountMinor) })
      : fix.kind === 'use_product'
        ? t('review.fix.useProduct', { name: name(fix.itemId), from: money(fix.fromMinor), to: money(fix.toMinor) })
        : t('review.fix.add', { amount: money(fix.amountMinor) });
  const icon = fix.kind === 'remove_line' ? 'minus-circle-outline' : fix.kind === 'use_product' ? 'calculator-variant-outline' : 'plus-circle-outline';
  return (
    <Button
      mode="outlined"
      icon={icon}
      contentStyle={styles.fixContent}
      labelStyle={styles.fixLabel}
      testID={`review-fix-${fix.kind}`}
      onPress={onApply}>
      {label}
    </Button>
  );
}

function ItemRow({
  item,
  invalid,
  hasSource,
  money,
  onPress,
}: {
  item: ItemDraft;
  invalid: boolean;
  hasSource: boolean;
  money: Money;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const values = readItemDraft(item);
  const detail =
    values && values.quantity !== null && values.unitPriceMinor !== null
      ? `${item.quantity} × ${money(values.unitPriceMinor)}`
      : values && values.quantity !== null
        ? `× ${item.quantity}`
        : null;
  const discount = values?.discountMinor === undefined ? null : t('receipt.line.discount', { amount: money(values.discountMinor) });
  const flag = invalid ? t('review.item.incomplete') : item.needsReview ? t(item.totalSuggested ? 'review.item.suggested' : 'review.item.check') : null;
  const amount = values ? money(values.totalMinor) : item.total;

  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityLabel={[item.name.trim() || '—', amount, flag].filter(Boolean).join(', ')}
      accessibilityHint={t('review.item.edit')}
      onPress={onPress}>
      <View style={styles.itemRow}>
        <View style={styles.flex}>
          <Text variant="bodyMedium" numberOfLines={2}>
            {item.name.trim().length > 0 ? item.name : '—'}
          </Text>
          {detail !== null || discount !== null ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {[detail, discount].filter((part) => part !== null).join(' · ')}
            </Text>
          ) : null}
          {flag ? (
            <View style={styles.flag}>
              <Icon source="alert-circle-outline" size={14} color={theme.colors.error} />
              <Text variant="labelSmall" style={{ color: theme.colors.error }}>
                {flag}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="bodyMedium" style={styles.itemAmount}>
          {amount}
        </Text>
        <Icon source={hasSource && (flag !== null) ? 'image-search-outline' : 'chevron-right'} size={18} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

function AmountInput({
  label,
  field,
  value,
  evaluation,
  onChange,
  signed = false,
  prominent = false,
}: {
  label: string;
  field: FormField;
  value: string;
  evaluation: FormEvaluation;
  onChange: (value: string) => void;
  signed?: boolean;
  prominent?: boolean;
}) {
  const { t, moneyFormat } = useTranslation();
  const invalid = evaluation.errors.has(field);
  return (
    <View>
      <TextInput
        mode="outlined"
        dense={!prominent}
        label={label}
        value={value}
        maxLength={16}
        keyboardType={signed ? 'numbers-and-punctuation' : 'decimal-pad'}
        error={invalid}
        left={<TextInput.Affix text={moneyFormat.symbol} />}
        style={prominent ? styles.total : undefined}
        testID={`review-${field}`}
        onChangeText={onChange}
      />
      {invalid ? (
        <HelperText type="error" testID={`review-${field}-error`}>
          {t(field === 'total' && value.trim().length === 0 ? 'review.total.required' : 'review.amount.invalid')}
        </HelperText>
      ) : null}
    </View>
  );
}

/**
 * Edits one line in a sheet at the bottom of the screen, under the strip of the photo the line
 * was read from. "Next" saves it and opens the next line that needs a look.
 */
function ItemSheet({
  initial,
  isNew,
  crop,
  cropWidth,
  hasNext,
  onCancel,
  onDone,
  onNext,
  onRemove,
}: {
  initial: ItemDraft;
  isNew: boolean;
  crop: { image: PreparedImage; origin: RowOrigin } | null;
  cropWidth: number;
  hasNext: boolean;
  onCancel: () => void;
  onDone: (draft: ItemDraft) => void;
  onNext: (draft: ItemDraft) => void;
  onRemove: () => void;
}) {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOverlap();
  const [draft, setDraft] = useState(initial);
  const [showError, setShowError] = useState(false);
  const valid = readItemDraft(draft) !== null;
  const offered = newLineTotal(initial, draft);
  const submit = (then: (value: ItemDraft) => void) => (valid ? then(draft) : setShowError(true));

  return (
    <Modal
      visible
      onDismiss={onCancel}
      style={[styles.sheetHost, keyboard > 0 ? { marginBottom: keyboard } : null]}
      contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface, paddingBottom: (keyboard > 0 ? 0 : insets.bottom) + 12 }]}>
      <View style={styles.sheetHeader}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t(isNew ? 'review.item.new' : 'review.item.edit')}
        </Text>
        <IconButton hitSlop={8} icon="close" accessibilityLabel={t('common.close')} onPress={onCancel} />
      </View>
      {crop ? (
        <View style={styles.field} testID="item-source">
          <RowCrop image={crop.image} box={crop.origin.box} width={cropWidth} outline={theme.colors.primary} />
          <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('review.item.source')}
          </Text>
        </View>
      ) : null}
      <TextInput
        mode="outlined"
        dense
        label={t('review.item.name')}
        value={draft.name}
        maxLength={200}
        autoFocus={isNew && draft.name.length === 0}
        testID="item-name"
        onChangeText={(name) => setDraft({ ...draft, name })}
      />
      {draft.name !== initial.name || draft.name.length === 0 ? <ItemNameOffers text={draft.name} testID="item-name-offers" onPick={(name) => setDraft({ ...draft, name })} /> : null}
      <View style={styles.dialogRow}>
        <TextInput
          mode="outlined"
          dense
          style={styles.flex}
          label={t('review.item.quantity')}
          value={draft.quantity}
          maxLength={10}
          keyboardType="decimal-pad"
          onChangeText={(quantity) => setDraft({ ...draft, quantity })}
        />
        <TextInput
          mode="outlined"
          dense
          style={styles.flex}
          label={t('review.item.unitPrice')}
          value={draft.unitPrice}
          maxLength={16}
          keyboardType="decimal-pad"
          onChangeText={(unitPrice) => setDraft({ ...draft, unitPrice })}
        />
      </View>
      <TextInput
        mode="outlined"
        dense
        label={t('review.item.total')}
        value={draft.total}
        maxLength={16}
        keyboardType="numbers-and-punctuation"
        left={<TextInput.Affix text={moneyFormat.symbol} />}
        testID="item-total"
        onChangeText={(total) => setDraft({ ...draft, total })}
      />
      {draft.totalSuggested && draft.total === initial.total ? (
        <HelperText type="info" testID="item-total-suggested">
          {t('review.item.suggested.body')}
        </HelperText>
      ) : null}
      {offered !== null ? (
        <Button
          compact
          mode="text"
          icon="calculator-variant-outline"
          style={styles.offer}
          testID="item-use-product"
          onPress={() => setDraft({ ...draft, total: formatAmountForInput(offered) })}>
          {t('review.item.useProduct', { amount: formatAmount(offered, moneyFormat, { alwaysShowFraction: true }) })}
        </Button>
      ) : null}
      <HelperText type="error" visible={showError && !valid}>
        {t('review.item.invalid')}
      </HelperText>
      <View style={styles.sheetActions}>
        {isNew ? null : (
          <Button textColor={theme.colors.error} icon="delete-outline" testID="item-remove" onPress={onRemove}>
            {t('review.item.delete')}
          </Button>
        )}
        <View style={styles.flex} />
        {hasNext ? (
          <Button mode="outlined" icon="arrow-right" testID="item-next" onPress={() => submit(onNext)}>
            {t('review.item.next')}
          </Button>
        ) : null}
        <Button mode="contained" testID="item-done" onPress={() => submit(onDone)}>
          {t('review.item.save')}
        </Button>
      </View>
    </Modal>
  );
}

const ZOOM_STEPS = [1, 2, 3] as const;

/** A photo of the receipt, with zoom steps for small thermal print (no gesture library needed). */
function PhotoViewer({ image, onClose }: { image: PreparedImage | null; onClose: () => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(0);
  const frameWidth = width - 32;
  const scale = ZOOM_STEPS[zoom] ?? 1;
  const imageWidth = frameWidth * scale;
  const close = () => {
    setZoom(0);
    onClose();
  };
  return (
    <Modal
      visible={image !== null}
      onDismiss={close}
      contentContainerStyle={[styles.viewer, { backgroundColor: theme.colors.surface, maxHeight: height * 0.85 }]}>
      {image ? (
        <>
          <View style={styles.viewerBar}>
            <IconButton hitSlop={8} icon="magnify-minus-outline" disabled={zoom === 0} accessibilityLabel={t('review.photo.zoomOut')} onPress={() => setZoom((value) => Math.max(0, value - 1))} />
            <Text variant="labelLarge">{`${formatCount(scale, language)}×`}</Text>
            <IconButton
              hitSlop={8}
              icon="magnify-plus-outline"
              disabled={zoom === ZOOM_STEPS.length - 1}
              accessibilityLabel={t('review.photo.zoomIn')}
              testID="photo-zoom-in"
              onPress={() => setZoom((value) => Math.min(ZOOM_STEPS.length - 1, value + 1))}
            />
            <View style={styles.flex} />
            <IconButton hitSlop={8} icon="close" accessibilityLabel={t('common.close')} onPress={close} />
          </View>
          <ScrollView>
            <ScrollView horizontal>
              <Image
                source={{ uri: image.uri }}
                accessibilityIgnoresInvertColors
                style={{ width: imageWidth, height: (imageWidth * image.height) / Math.max(1, image.width) }}
              />
            </ScrollView>
          </ScrollView>
        </>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  retake: { alignSelf: 'flex-start' },
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  summary: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  field: {
    gap: 6,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  section: {
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 48,
  },
  notice: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderRadius: 12,
  },
  photos: {
    gap: 8,
  },
  thumbnail: {
    borderRadius: 8,
  },
  thumbnailImage: {
    width: 72,
    height: 96,
    borderRadius: 8,
  },
  chips: {
    gap: 8,
  },
  items: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  itemAmount: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  flag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  addItem: {
    alignSelf: 'flex-start',
  },
  offer: {
    alignSelf: 'flex-start',
  },
  unreadText: {
    flex: 1,
    gap: 4,
  },
  totalCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unreadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fixContent: {
    justifyContent: 'flex-start',
    minHeight: 48,
  },
  fixLabel: {
    textAlign: 'left',
    flexShrink: 1,
  },
  total: {
    fontSize: 28,
    fontVariant: ['tabular-nums'],
  },
  mono: {
    fontFamily: 'monospace',
  },
  rawText: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  saveContent: {
    minHeight: 52,
  },
  dialogRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetHost: {
    justifyContent: 'flex-end',
  },
  sheet: {
    marginTop: 'auto',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewer: {
    margin: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  viewerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
});

/** A line's photo (1 = top) and its box as fractions of that photo, clamped and in order (D-100). */
function sourceFields(
  origin: RowOrigin | undefined,
  images: readonly PreparedImage[],
): { sourcePart: number | null; sourceBox: ReceiptSourceBox | null } {
  const image = origin ? images[origin.part] : undefined;
  if (!origin || !image || image.width <= 0 || image.height <= 0 || origin.part >= MAX_SOURCE_PART) return { sourcePart: null, sourceBox: null };
  const fraction = (value: number, size: number) => Math.min(1, Math.max(0, Math.round((value / size) * 10_000) / 10_000));
  const box = {
    left: fraction(origin.box.left, image.width),
    top: fraction(origin.box.top, image.height),
    right: fraction(origin.box.right, image.width),
    bottom: fraction(origin.box.bottom, image.height),
  };
  return { sourcePart: origin.part + 1, sourceBox: box.left < box.right && box.top < box.bottom ? box : null };
}
