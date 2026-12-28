import { DatePicker } from '@/components/date-picker';
import { SelectChip } from '@/components/select-chip';
import { scaleStep } from '@/domain/money/currency';
import { useFocusEffect, useLocalSearchParams, usePreventRemove, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { TextInput as NativeTextInput, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  Button,
  Chip,
  Dialog,
  HelperText,
  Icon,
  IconButton,
  Portal,
  SegmentedButtons,
  Surface,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { SkeletonChips, SkeletonGroup } from '@/components/skeleton';
import { normalizeCategoryName, type Category } from '@/domain/category/category';
import { guessIcon } from '@/domain/category/category-ranking';
import type { CategorySuggestion } from '@/domain/category/category-suggestion';
import { CATEGORY_COLORS } from '@/domain/category/category-style';
import { canHaveWallet, walletForProvider } from '@/domain/habit/wallets';
import { addDays, isValidLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import {
  ENTRY_TEXT_LIMITS,
  QUICK_AMOUNTS_MINOR,
  addToAmount,
  amountInputText,
  emptyEntryForm,
  evaluateEntry,
  isEntryDirty,
  suggestedCategory,
  toManualEntryInput,
  withType,
  type EntryForm,
  type EntryProblem,
} from '@/domain/transaction/manual-entry';
import { amountAfterItems, itemsFromLines, itemsSum, mainItemCategory, sameItems, toItemInputs, type EntryItem } from '@/domain/transaction/entry-items';
import type { Sphere, TransactionDetail, TransactionType } from '@/domain/transaction/transaction';
import {
  entryFormFromTransaction,
  hasEntryChanged,
  lockedFields,
  needsDuplicateCheck,
  toEditInput,
} from '@/domain/transaction/transaction-edit';
import { CategoryPicker, type CreateCategoryOutcome } from '@/features/categories/category-picker';
import { suggestionText } from '@/features/categories/suggestion-text';
import { LimitMeters } from '@/features/limits/limit-meter';
import { AMOUNT_MAX_FONT_SCALE, amountFontSize } from '@/features/transactions/amount-size';
import { EntryItemsCard } from '@/features/transactions/entry-items';
import { EntryShortcuts, PasteButton, PastedNote, ShopCreditSwitch, SphereToggle, type PastedFill } from '@/features/transactions/entry-extras';
import { DescriptionOffers, PayeeOffers } from '@/features/suggest/text-offers';
import { useEntryTexts } from '@/features/suggest/use-entry-texts';
import { usualWallet } from '@/domain/transaction/past-texts';
import { useWalletChoice } from '@/features/wallets/use-wallet-choice';
import { WalletPicker } from '@/features/wallets/wallet-picker';
import { categoryPartsOf, editedParts } from '@/domain/lines/category-parts';
import { useLimitMeters } from '@/features/limits/use-limit-meters';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { CategoryError } from '@/services/category-service';
import { TransactionSaveError } from '@/services/transaction-service';
import {
  useCategoryService,
  useCategorySuggester,
  useHelperStats,
  useLedgerService,
  useLineCategoryService,
  useLoopService,
  useReceiptMatchService,
  useSettingsService,
  useTransactionServices,
  useWorkflowRunner,
} from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { useShoppingStore } from '@/stores/shopping-store';
import { useUndoStore } from '@/stores/undo-store';
import { systemClock } from '@/utils/clock';

type CategoriesState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | {
      readonly status: 'ready';
      readonly categories: readonly Category[];
      /** Categories that fit each type, best first for the picker. */
      readonly ranked: Readonly<Record<TransactionType, readonly Category[]>>;
    };

type Exit = { readonly kind: 'saved'; readonly type: TransactionType } | { readonly kind: 'edited' } | { readonly kind: 'discarded' };

/** Long enough not to re-suggest on every key press, short enough to feel live. */
const SUGGEST_DELAY_MS = 300;

/** Route params that pre-fill a new entry: a wish being bought, a family pot's "Add it" (SRS §23.5), or a Quick Add preset (D-194). */
interface EntryParams {
  readonly amount?: string;
  readonly type?: string;
  readonly merchant?: string;
  readonly description?: string;
  readonly notes?: string;
  readonly categoryId?: string;
  readonly sphere?: string;
  readonly wishId?: string;
  readonly moneyPlaceId?: string;
  /** "Add again": the entry whose typed items come along (D-271). */
  readonly itemsFrom?: string;
  [key: string]: string | string[] | undefined;
}

function prefilled(today: LocalDate, params: EntryParams, sphere: Sphere | undefined): EntryForm {
  const base = emptyEntryForm(today);
  const text = (value: string | undefined, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
  const type = params.type === 'income' || params.type === 'expense' ? params.type : base.type;
  const parsedSphere = params.sphere === 'business' || params.sphere === 'household' ? params.sphere : sphere;
  return {
    ...base,
    type,
    amount: text(params.amount, 16),
    merchant: text(params.merchant, ENTRY_TEXT_LIMITS.merchant),
    description: text(params.description, ENTRY_TEXT_LIMITS.description),
    notes: text(params.notes, ENTRY_TEXT_LIMITS.notes),
    categoryId: typeof params.categoryId === 'string' && params.categoryId.length > 0 ? params.categoryId : null,
    ...(parsedSphere === undefined ? {} : { sphere: parsedSphere }),
  };
}

interface TransactionEntryScreenProps {
  /** A saved transaction to edit. Without it the screen makes a new manual entry. */
  readonly editing?: TransactionDetail;
}

/**
 * Manual income or expense entry (SRS §6.2), and the edit form for a saved one (SRS §6.3).
 * Nothing is shown as saved before the database write succeeds.
 */
export function TransactionEntryScreen({ editing }: TransactionEntryScreenProps = {}) {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ledger = useLedgerService();
  const categoryService = useCategoryService();
  const { transactions, newId } = useTransactionServices();
  const offerUndo = useUndoStore((state) => state.offer);
  const loop = useLoopService();
  const settingsService = useSettingsService();
  const businessMode = useSettingsStore((state) => state.businessMode);
  const lastSphere = useSettingsStore((state) => state.lastSphere);
  const params = useLocalSearchParams<EntryParams>();
  const wishId = editing === undefined && typeof params.wishId === 'string' ? params.wishId : null;

  const today = useMemo(() => toLocalDate(systemClock()), []);
  const yesterday = useMemo(() => addDays(today, -1), [today]);
  const [id] = useState(() => editing?.id ?? newId());
  const [initial] = useState<EntryForm>(() =>
    editing ? entryFormFromTransaction(editing) : prefilled(today, params, businessMode ? lastSphere : undefined),
  );
  const [form, setForm] = useState<EntryForm>(initial);
  const source = editing?.source ?? 'manual';
  const locked = useMemo(() => lockedFields(source), [source]);
  const pastTexts = useEntryTexts(form.type);
  const usualWalletId = useMemo(() => usualWallet(pastTexts.entries, form.merchant), [pastTexts, form.merchant]);
  // The field last written in. Kept when it loses focus, so a tap on an offer always lands.
  const [writing, setWriting] = useState<'merchant' | 'description' | null>(null);
  const wallets = useWalletChoice(form.type, {
    usualId: usualWalletId,
    initial: editing ? (editing.moneyPlace?.id ?? null) : typeof params.moneyPlaceId === 'string' ? params.moneyPlaceId : undefined,
    ...(editing?.moneyPlace == null ? {} : { keepId: editing.moneyPlace.id }),
  });
  const walletFits = editing === undefined || canHaveWallet(editing);
  // What was bought (D-271). A receipt already says it, so an entry that holds one has no list to type.
  const canHaveItems = editing === undefined || (editing.source !== 'receipt' && editing.source !== 'reconcile' && editing.receipts.every((receipt) => receipt.typed));
  const [initialItems] = useState<readonly EntryItem[]>(() => (editing !== undefined && canHaveItems ? itemsFromLines(editing.receipts.flatMap((receipt) => receipt.items)) : []));
  const [items, setItems] = useState(initialItems);
  const itemsFrom = editing === undefined && typeof params.itemsFrom === 'string' ? params.itemsFrom : null;
  const lineService = useLineCategoryService();
  const itemMatch = useReceiptMatchService();
  const shoppingChanged = useShoppingStore((state) => state.changed);
  const [loaded, setLoaded] = useState<CategoriesState>({ status: 'loading' });
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<TranslationKey | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  // D-98: the new amount is below what the entry's receipts cover; ask before lowering them.
  const [askLowerLinks, setAskLowerLinks] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pasted, setPasted] = useState<PastedFill | null>(null);
  const [pickingDate, setPickingDate] = useState(false);
  const [feeAdded, setFeeAdded] = useState(false);
  const [shopCredit, setShopCredit] = useState(false);
  // Lending, borrowing or a wish: the typed amount moves to that screen, so nothing is discarded.
  const [handoff, setHandoff] = useState<Href | null>(null);
  const [exit, setExit] = useState<Exit | null>(null);
  const suggester = useCategorySuggester();
  const workflows = useWorkflowRunner();
  const helperStats = useHelperStats();
  const [suggestions, setSuggestions] = useState<readonly CategorySuggestion[]>([]);
  const itemsPlaced = form.type === 'expense' && mainItemCategory(items) !== null;
  // Once the user picks a category (or it came with the entry), suggestions never change it.
  const [categoryTouched, setCategoryTouched] = useState(editing !== undefined || initial.categoryId !== null);

  // "Add again" brings the typed items along; without them the entry can still be typed.
  useEffect(() => {
    if (itemsFrom === null) return undefined;
    let cancelled = false;
    Promise.all([ledger.getTransaction(itemsFrom), ledger.listExpenseCategories()]).then(
      ([from, live]) => {
        const copied = itemsFromLines((from?.receipts ?? []).filter((receipt) => receipt.typed).flatMap((receipt) => receipt.items));
        if (!cancelled) setItems((current) => (current.length > 0 ? current : copied.map((item) => ({ ...item, id: newId(), categoryId: live.some((category) => category.id === item.categoryId) ? item.categoryId : null }))));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, itemsFrom, newId]);

  // Suggest from the payee and description a moment after typing stops.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      suggester.suggest({ type: form.type, merchant: form.merchant, description: form.description }).then(
        (found) => {
          if (cancelled) return;
          setSuggestions(found);
          const top = found[0];
          // The items say more about the entry than its shop does.
          if (!categoryTouched && !itemsPlaced && top !== undefined && top.confidence === 'high') {
            setForm((current) => (current.type === form.type ? { ...current, categoryId: top.categoryId } : current));
          }
        },
        () => {
          // Suggestions are optional; the picker keeps working without them.
          if (!cancelled) setSuggestions([]);
        },
      );
    }, SUGGEST_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [suggester, form.type, form.merchant, form.description, categoryTouched, itemsPlaced]);

  const evaluation = useMemo(() => evaluateEntry(form, today), [form, today]);
  const categories = loaded.status === 'ready' ? loaded.categories : [];
  const ranked = useMemo(() => {
    const usual = loaded.status === 'ready' ? loaded.ranked[form.type] : [];
    // Suggestions for what was typed go first, in their order; the usual ranking follows.
    const suggestedIds = suggestions.map((suggestion) => suggestion.categoryId);
    const best = [
      ...suggestedIds.flatMap((id) => usual.filter((category) => category.id === id)),
      ...usual.filter((category) => !suggestedIds.includes(category.id)),
    ];
    // An entry filed under a hidden category still shows it, so editing other fields keeps it.
    if (editing?.categoryId == null || editing.categoryName === null || form.categoryId !== editing.categoryId) return best;
    if (best.some((category) => category.id === editing.categoryId)) return best;
    const kept: Category = {
      id: editing.categoryId,
      name: editing.categoryName,
      icon: editing.categoryIcon ?? 'dots-horizontal-circle',
      color: editing.categoryColor ?? '#6C757D',
      type: editing.type,
      isDefault: editing.categoryIsDefault,
      pinned: false,
    };
    return [kept, ...best];
  }, [loaded, form.type, form.categoryId, editing, suggestions]);

  const loadCategories = useCallback(() => {
    let cancelled = false;
    Promise.all([ledger.listCategories(), ledger.rankCategories('expense'), ledger.rankCategories('income')]).then(
      ([list, expense, income]) => {
        if (cancelled) return;
        const best = { expense, income };
        setLoaded({ status: 'ready', categories: list, ranked: best });
        // Pre-select the best category. A new entry also drops a choice that was hidden meanwhile;
        // an edit keeps its category even when hidden, since the service allows keeping it.
        setForm((current) =>
          current.categoryId !== null && (editing !== undefined || list.some((category) => category.id === current.categoryId))
            ? current
            : { ...current, categoryId: best[current.type][0]?.id ?? suggestedCategory(current.type, list) },
        );
      },
      () => {
        if (!cancelled) setLoaded({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, editing]);

  // Reloads on return from managing categories, so a new or renamed one shows at once.
  useFocusEffect(loadCategories);

  const createCategory = async (name: string): Promise<CreateCategoryOutcome> => {
    const id = newId();
    const icon = guessIcon(name) ?? (form.type === 'income' ? 'cash' : 'shopping');
    const color = CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length] ?? CATEGORY_COLORS[0];
    try {
      await categoryService.create({ id, name, icon, color, type: form.type });
      const created = { id, name: normalizeCategoryName(name), icon, color, type: form.type, isDefault: false, pinned: false };
      setLoaded((current) =>
        current.status !== 'ready'
          ? current
          : {
              status: 'ready',
              categories: [...current.categories, created],
              ranked: { ...current.ranked, [form.type]: [...current.ranked[form.type], created] },
            },
      );
      return { ok: true, category: created };
    } catch (error) {
      return { ok: false, message: t(error instanceof CategoryError ? `category.error.${error.code}` : 'category.error.failed') };
    }
  };

  const itemsChanged = !sameItems(items, initialItems);
  const dirty = itemsChanged || (editing ? hasEntryChanged({ ...form, moneyPlaceId: wallets.value }, initial) : isEntryDirty(form));
  usePreventRemove(exit === null && handoff === null && dirty, () => setConfirmDiscard(true));

  useEffect(() => {
    if (handoff !== null) router.replace(handoff);
  }, [handoff, router]);

  useEffect(() => {
    if (exit === null) return;
    router.back();
    if (exit.kind === 'saved') router.navigate({ pathname: '/transactions', params: { saved: exit.type, entry: id } });
  }, [exit, router, id]);

  const set = (patch: Partial<EntryForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaveError(null);
  };

  const changeItems = (next: readonly EntryItem[]) => {
    setItems(next);
    const main = mainItemCategory(next);
    const category = categoryTouched || !categories.some((entry) => entry.id === main) ? {} : { categoryId: main };
    set({ amount: amountAfterItems(form.amount, items, next), ...category });
  };

  /** After a save: remembers where the user put items, and counts them as bought (D-108, D-224). Never blocks. */
  const followItems = (itemListId: string | null) => {
    if (itemListId === null) return;
    itemMatch.matchSure(itemListId).then(shoppingChanged, () => undefined);
    const before = new Map(initialItems.map((item) => [item.id, item]));
    const taught = items.flatMap(({ id: itemId, name, categoryId, itemKind, categorySource }) => {
      const was = before.get(itemId);
      return categorySource !== 'user' || categoryId === null || (was?.name === name && was.categoryId === categoryId) ? [] : [{ name, categoryId, itemKind }];
    });
    if (taught.length > 0) lineService.learn(taught).catch(() => undefined);
  };

  const save = async (duplicateAccepted: boolean, lowerReceiptLinks = false) => {
    setConfirmDuplicate(false);
    setAskLowerLinks(false);
    setShowErrors(true);
    const base = toManualEntryInput(form, evaluation, id);
    if (base === null) return;
    if (shopCredit && form.type === 'expense' && base.merchant === null) return;
    const input = {
      ...base,
      // Shop credit is paid later, so no wallet has paid yet; Baki Khata asks when it is settled.
      ...(walletFits ? { moneyPlaceId: shopCredit && form.type === 'expense' ? null : wallets.value } : {}),
      ...(pasted === null ? {} : { pasted: true, externalRefHash: pasted.hash }),
      ...(shopCredit && form.type === 'expense' ? { shopCredit: true } : {}),
      ...(canHaveItems ? { items: form.type === 'expense' ? toItemInputs(items) : [] } : {}),
    };
    setSaving(true);
    setSaveError(null);
    try {
      if (!duplicateAccepted && (!editing || needsDuplicateCheck(input, editing))) {
        const matches = await transactions.findPossibleDuplicates(input.transactionDate, input.amountMinor, input.type);
        if (matches.some((match) => match.id !== id)) {
          setConfirmDuplicate(true);
          return;
        }
      }
      if (editing) {
        const edit = toEditInput(input, editing);
        if (edit === null) return;
        const result = await transactions.update(edit, { lowerReceiptLinks });
        // Offered only once the change is in the database.
        if (result.status === 'updated') {
          offerUndo({ undoId: result.undoId, kind: 'updated', type: input.type, transactionId: id });
          followItems(result.itemListId);
        }
        setExit({ kind: 'edited' });
      } else {
        followItems((await transactions.addManual(input)).itemListId);
        // The entry is saved; the rest only follows it and never holds it up.
        if (wishId !== null) loop.markWishBought(wishId, input.id).catch(() => undefined);
        if (form.sphere !== undefined && form.sphere !== lastSphere) settingsService.setLastSphere(form.sphere).catch(() => undefined);
        // Counts and the journal never hold up the saved entry (D-134, D-136).
        if (!categoryTouched && suggestions[0] !== undefined && suggestions[0].categoryId === input.categoryId) {
          helperStats.kept('category_suggester').catch(() => undefined);
        }
        if (input.type === 'income') {
          workflows
            .runAll('salary_day', 'income_logged', [async () => ({ entry: input.id }), async () => undefined])
            .catch(() => undefined);
        }
        setExit({ kind: 'saved', type: input.type });
      }
    } catch (error) {
      if (error instanceof TransactionSaveError && error.code === 'BELOW_RECEIPTS' && !lowerReceiptLinks) {
        setAskLowerLinks(true);
        return;
      }
      setSaveError(error instanceof TransactionSaveError ? `entry.error.${error.code}` : 'entry.error.save');
    } finally {
      setSaving(false);
    }
  };

  // A category the app guessed says nothing about who was paid.
  const chosenCategoryId = categoryTouched ? form.categoryId : null;
  const topSuggestion = categoryTouched ? undefined : suggestions[0];
  const hinted = topSuggestion === undefined ? undefined : ranked.find((category) => category.id === topSuggestion.categoryId);
  const suggestionHint =
    topSuggestion === undefined || hinted === undefined
      ? null
      : suggestionText(topSuggestion, categoryLabel(hinted, t, hinted.name), form.merchant.trim(), t, language);

  const amountError = showErrors ? evaluation.errors.get('amount') : undefined;
  const categoryError = showErrors && evaluation.errors.has('category');
  const dateInvalid = evaluation.errors.has('date');
  const pickedDate = isValidLocalDate(form.date) ? form.date : today;
  const money = (minor: number) => formatAmount(minor, moneyFormat, { alwaysShowFraction: true });
  // Live limit meters (D-115). An edited entry is not counted twice, and its receipt items keep their categories (D-270).
  const saved =
    editing === undefined || editing.type !== 'expense' || editing.categoryId === null
      ? undefined
      : {
          date: editing.transactionDate,
          parts: editing.categoryParts.length > 0 ? editing.categoryParts : [{ categoryId: editing.categoryId, amountMinor: editing.amountMinor }],
        };
  const { meters, labelOf } = useLimitMeters({
    date: evaluation.errors.has('date') ? null : form.date,
    parts:
      form.type !== 'expense' || form.categoryId === null || evaluation.amountMinor === null
        ? null
        : items.length > 0 && editing?.oneCategory !== true
          ? categoryPartsOf(evaluation.amountMinor, form.categoryId, {
              lines: items.map((item) => ({ categoryId: item.categoryId, band: null, totalMinor: item.totalMinor })),
              taxMinor: null,
              discountMinor: null,
              roundingMinor: null,
              totalMinor: itemsSum(items),
            })
          : editedParts(itemsChanged ? [] : (saved?.parts ?? []), editing?.categoryId ?? null, form.categoryId, evaluation.amountMinor),
    saved,
  });

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="entry-screen">
        {locked.size > 0 ? (
          <View style={[styles.lockNote, { backgroundColor: theme.colors.secondaryContainer }]} testID="entry-locked">
            <Icon source="lock-outline" size={18} color={theme.colors.onSecondaryContainer} />
            <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSecondaryContainer }]}>
              {t('edit.lockedByReceipt')}
            </Text>
          </View>
        ) : null}

        <SegmentedButtons
          value={form.type}
          onValueChange={(value) => {
            if (value !== 'expense' && value !== 'income') return;
            setForm((current) => {
              const next = withType(current, value, categories);
              // A category that no longer fits is replaced by the best one for the new type.
              const best = loaded.status === 'ready' ? loaded.ranked[value][0]?.id : undefined;
              return next.categoryId === current.categoryId || best === undefined ? next : { ...next, categoryId: best };
            });
          }}
          buttons={[
            {
              value: 'expense',
              label: t('transactions.type.expense'),
              icon: 'minus-circle-outline',
              testID: 'entry-type-expense',
              disabled: locked.has('type'),
            },
            {
              value: 'income',
              label: t('transactions.type.income'),
              icon: 'plus-circle-outline',
              testID: 'entry-type-income',
              disabled: locked.has('type'),
            },
          ]}
        />

        <AmountField
          type={form.type}
          value={form.amount}
          amountMinor={evaluation.amountMinor}
          error={amountError}
          locked={locked.has('amount')}
          autoFocus={!editing}
          onChange={(amount) => set({ amount })}
        />

        {editing === undefined ? (
          <>
            <PasteButton
              today={today}
              findPasted={(hash) => transactions.findPasted(hash)}
              onFill={(fill) => {
                setPasted(fill);
                setFeeAdded(false);
                // Two wallets of the sender's kind, or none: the user says which.
                wallets.choose(walletForProvider(fill.draft.provider, wallets.places)?.id ?? null);
                // Cash out fills only its fee (D-153); with no fee the amount stays empty for the user.
                const amountMinor = fill.draft.amountMinor;
                setForm((current) => {
                  const typed = withType(current, fill.draft.type, categories);
                  const best = loaded.status === 'ready' ? loaded.ranked[fill.draft.type][0]?.id : undefined;
                  return {
                    ...typed,
                    categoryId: typed.categoryId ?? best ?? null,
                    amount: amountMinor > 0 ? amountInputText(amountMinor) : '',
                    merchant: fill.draft.merchant ?? current.merchant,
                    date: fill.draft.date ?? current.date,
                  };
                });
                setSaveError(null);
              }}
            />
            {pasted !== null ? (
              <PastedNote
                fill={pasted}
                feeAdded={feeAdded}
                money={money}
                onMove={() => {
                  const { move, provider } = pasted.draft;
                  if (move === null) return;
                  const own = walletForProvider(provider, wallets.places)?.id;
                  const cash = wallets.places.filter((place) => place.kind === 'cash');
                  const other = cash.length === 1 && cash[0]?.id !== own ? cash[0]?.id : undefined;
                  const [from, to] = move.direction === 'out' ? [own, other] : [undefined, own];
                  setHandoff({
                    pathname: '/plan/transfer',
                    params: {
                      amount: amountInputText(move.amountMinor),
                      ...(move.chargeMinor === null || move.chargeMinor === 0 ? {} : { charge: amountInputText(move.chargeMinor) }),
                      ...(from === undefined ? {} : { from }),
                      ...(to === undefined ? {} : { to }),
                      ...(pasted.draft.date === null ? {} : { date: pasted.draft.date }),
                    },
                  });
                }}
                onAddFee={() => {
                  const fee = pasted.draft.feeMinor;
                  if (fee === null) return;
                  setFeeAdded(true);
                  setForm((current) => ({ ...current, amount: addToAmount(current.amount, fee) }));
                }}
              />
            ) : null}
            {form.type === 'expense' && pasted === null ? (
              <EntryShortcuts
                onMove={() => setHandoff({ pathname: '/plan/transfer', params: { amount: form.amount } })}
                onLent={() => setHandoff({ pathname: '/baki/new', params: { kind: 'lent', amount: form.amount } })}
                onBorrowed={() => setHandoff({ pathname: '/baki/new', params: { kind: 'borrowed', amount: form.amount } })}
                onWish={() => setHandoff({ pathname: '/wishes', params: { amount: form.amount, name: form.description || form.merchant } })}
              />
            ) : null}
          </>
        ) : null}

        {businessMode && form.sphere !== undefined ? <SphereToggle value={form.sphere} onChange={(sphere) => set({ sphere })} /> : null}

        {/* Paid to comes before the category, so the category can be suggested from it. */}
        <View style={styles.section}>
          <TextInput
            mode="outlined"
            dense
            label={t(form.type === 'expense' ? 'entry.merchant.expense' : 'entry.merchant.income')}
            value={form.merchant}
            maxLength={ENTRY_TEXT_LIMITS.merchant}
            testID="entry-merchant"
            onFocus={() => setWriting('merchant')}
            onChangeText={(merchant) => set({ merchant })}
          />
          {writing === 'merchant' || (editing === undefined && form.merchant.length === 0) ? (
            <PayeeOffers history={pastTexts} text={form.merchant} categoryId={chosenCategoryId} testID="entry-merchant-offers" onPick={(merchant) => set({ merchant })} />
          ) : null}
          {editing === undefined && form.type === 'expense' ? (
            <ShopCreditSwitch value={shopCredit} merchantMissing={showErrors && form.merchant.trim().length === 0} onChange={setShopCredit} />
          ) : null}
        </View>

        {walletFits && !(shopCredit && form.type === 'expense') ? (
          <WalletPicker label={t(form.type === 'expense' ? 'wallet.paidFrom' : 'wallet.receivedIn')} wallets={wallets} keep={editing?.moneyPlace ?? null} testID="entry-wallet" />
        ) : null}

        {canHaveItems && form.type === 'expense' ? (
          <EntryItemsCard
            items={items}
            amountMinor={evaluation.amountMinor}
            entryCategoryId={form.categoryId}
            merchant={form.merchant}
            categories={categories}
            money={money}
            onChange={changeItems}
            onUseSum={() => set({ amount: amountInputText(itemsSum(items)) })}
          />
        ) : null}

        <View style={styles.section}>
          <Text variant="titleSmall">{t('entry.category')}</Text>
          {loaded.status === 'loading' ? (
            <SkeletonGroup label={t('entry.category')} testID="entry-categories-loading">
              <SkeletonChips count={6} />
            </SkeletonGroup>
          ) : loaded.status === 'error' ? (
            <View style={styles.inline}>
              <HelperText type="error">{t('transactions.loadError')}</HelperText>
              <Button
                onPress={() => {
                  setLoaded({ status: 'loading' });
                  loadCategories();
                }}>
                {t('common.retry')}
              </Button>
            </View>
          ) : (
            <CategoryPicker
              categories={ranked}
              selectedId={form.categoryId}
              onSelect={(categoryId) => {
                setCategoryTouched(true);
                set({ categoryId });
              }}
              hint={suggestionHint}
              onCreate={createCategory}
              onManage={() => router.push('/settings/categories')}
            />
          )}
          {categoryError ? <HelperText type="error">{t('entry.category.required')}</HelperText> : null}
          <LimitMeters meters={meters} labelOf={labelOf} money={money} />
        </View>

        <View style={styles.section}>
          <View style={styles.chips}>
            {[
              { date: today, label: t('entry.date.today'), testID: 'entry-date-today' },
              { date: yesterday, label: t('entry.date.yesterday'), testID: 'entry-date-yesterday' },
            ].map((option) => {
              const selected = form.date === option.date;
              return (
                <SelectChip
                  key={option.testID}
                  icon={selected ? 'check' : 'calendar'}
                  mode={selected ? 'flat' : 'outlined'}
                  selected={selected}
                  accessibilityState={{ selected }}
                  testID={option.testID}
                  onPress={() => set({ date: option.date })}>
                  {option.label}
                </SelectChip>
              );
            })}
          </View>
          <Button
            mode="outlined"
            icon="calendar"
            contentStyle={styles.dateButton}
            accessibilityLabel={`${t('entry.date')}: ${formatDate(form.date, language)}`}
            testID="entry-date"
            onPress={() => setPickingDate(true)}>
            {formatDate(form.date, language)}
          </Button>
          <DatePicker
            visible={pickingDate}
            value={pickedDate}
            onDismiss={() => setPickingDate(false)}
            onPick={(date) => {
              setPickingDate(false);
              set({ date });
            }}
          />
          {dateInvalid ? (
            <HelperText type="error" testID="entry-date-error">
              {t('entry.date.invalid')}
            </HelperText>
          ) : evaluation.futureDate ? (
            <HelperText type="info" testID="entry-date-future">
              {t('entry.date.future', { date: formatDate(form.date, language) })}
            </HelperText>
          ) : null}
        </View>

        <View style={styles.section}>
          <TextInput
            mode="outlined"
            dense
            label={t('entry.description')}
            value={form.description}
            maxLength={ENTRY_TEXT_LIMITS.description}
            testID="entry-description"
            onFocus={() => setWriting('description')}
            onChangeText={(description) => set({ description })}
          />
          {writing === 'description' || (editing === undefined && form.description.length === 0 && form.merchant.trim().length > 0) ? (
            <DescriptionOffers
              history={pastTexts}
              text={form.description}
              merchant={form.merchant}
              categoryId={chosenCategoryId}
              testID="entry-description-offers"
              onPick={(description) => set({ description })}
            />
          ) : null}
          <TextInput
            mode="outlined"
            dense
            multiline
            label={t('entry.notes')}
            value={form.notes}
            maxLength={ENTRY_TEXT_LIMITS.notes}
            testID="entry-notes"
            onChangeText={(notes) => set({ notes })}
          />
        </View>
      </ScrollView>

      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {saveError ? (
          <HelperText type="error" testID="entry-save-error">
            {t(saveError)}
          </HelperText>
        ) : null}
        <ActionButton
          kind="leave"
          mode="contained"
          icon="content-save"
          contentStyle={styles.saveContent}
          label={t(editing ? 'edit.save' : 'entry.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={saveError ? t(saveError) : undefined}
          status={saving ? 'busy' : saveError ? 'failed' : 'idle'}
          disabled={loaded.status !== 'ready'}
          testID="entry-save"
          onPress={() => void save(false)}
        />
      </Surface>

      <Portal>
        <Dialog visible={confirmDuplicate} onDismiss={() => setConfirmDuplicate(false)}>
          <Dialog.Title>{t('entry.duplicate.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" testID="entry-duplicate">
              {t('entry.duplicate.body', {
                amount: evaluation.amountMinor === null ? '' : money(evaluation.amountMinor),
                date: formatDate(form.date, language),
              })}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button testID="entry-duplicate-cancel" onPress={() => setConfirmDuplicate(false)}>
              {t('common.cancel')}
            </Button>
            <Button testID="entry-duplicate-save" onPress={() => void save(true)}>
              {t('entry.duplicate.save')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={askLowerLinks} onDismiss={() => setAskLowerLinks(false)}>
          <Dialog.Title>{t('entry.lowerLinks.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" testID="entry-lower-links">
              {t('entry.lowerLinks.body', { amount: evaluation.amountMinor === null ? '' : money(evaluation.amountMinor) })}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAskLowerLinks(false)}>{t('common.cancel')}</Button>
            <Button testID="entry-lower-links-confirm" onPress={() => void save(true, true)}>
              {t('entry.lowerLinks.confirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={confirmDiscard} onDismiss={() => setConfirmDiscard(false)}>
          <Dialog.Title>{t(editing ? 'edit.discard.title' : 'entry.discard.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t(editing ? 'edit.discard.body' : 'entry.discard.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmDiscard(false)}>{t('entry.discard.keep')}</Button>
            <Button
              textColor={theme.colors.error}
              testID="entry-discard-confirm"
              onPress={() => {
                setConfirmDiscard(false);
                setExit({ kind: 'discarded' });
              }}>
              {t('entry.discard')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </KeyboardScreen>
  );
}

interface AmountFieldProps {
  readonly type: TransactionType;
  readonly value: string;
  readonly amountMinor: number | null;
  readonly error: EntryProblem | undefined;
  /** Shown but not editable, as for a receipt's total. */
  readonly locked: boolean;
  readonly autoFocus: boolean;
  readonly onChange: (value: string) => void;
}

/** The amount comes first and largest. The sign and the type label, not only the colour, say which way it goes. */
function AmountField({ type, value, amountMinor, error, locked, autoFocus, onChange }: AmountFieldProps) {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const input = useRef<ComponentRef<typeof NativeTextInput>>(null);
  const [focused, setFocused] = useState(false);
  const { fontScale } = useWindowDimensions();
  const [fieldWidth, setFieldWidth] = useState<number | null>(null);
  const accent = type === 'expense' ? theme.colors.error : theme.colors.primary;
  const onAccent = type === 'expense' ? theme.colors.onError : theme.colors.onPrimary;
  const borderColor = error ? theme.colors.error : focused ? theme.colors.primary : theme.colors.outlineVariant;

  return (
    <View style={styles.section}>
      <Pressable
        accessible={false}
        style={[styles.amountCard, { backgroundColor: theme.colors.elevation.level1, borderColor }]}
        onPress={() => input.current?.focus()}>
        <View style={styles.amountHeader}>
          <Text variant="labelLarge" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('entry.amount')}
          </Text>
          <View style={[styles.typeBadge, { backgroundColor: accent }]}>
            <Icon source={type === 'expense' ? 'arrow-top-right' : 'arrow-bottom-left'} size={14} color={onAccent} />
            <Text variant="labelMedium" style={{ color: onAccent }}>
              {t(`transactions.type.${type}`)}
            </Text>
          </View>
        </View>

        <View style={styles.amountRow}>
          <Text style={[styles.amountSymbol, { color: accent }]} maxFontSizeMultiplier={1.4}>
            {moneyFormat.symbol}
          </Text>
          <NativeTextInput
            ref={input}
            value={value}
            placeholder="0"
            placeholderTextColor={theme.colors.outline}
            keyboardType="decimal-pad"
            maxLength={16}
            autoFocus={autoFocus}
            editable={!locked}
            selectionColor={accent}
            cursorColor={accent}
            maxFontSizeMultiplier={AMOUNT_MAX_FONT_SCALE}
            accessibilityLabel={t('entry.amount')}
            style={[styles.amountInput, { color: theme.colors.onSurface, fontSize: amountFontSize(value, fieldWidth, fontScale) }]}
            onLayout={(event) => setFieldWidth(event.nativeEvent.layout.width)}
            testID="entry-amount"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChangeText={onChange}
          />
          {locked ? (
            <Icon source="lock-outline" size={22} color={theme.colors.onSurfaceVariant} />
          ) : value.length > 0 ? (
            <IconButton
              hitSlop={8}
              icon="close-circle"
              size={22}
              iconColor={theme.colors.onSurfaceVariant}
              accessibilityLabel={t('entry.amount.clear')}
              testID="entry-amount-clear"
              onPress={() => onChange('')}
            />
          ) : null}
        </View>

        {error ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.error }} accessibilityLiveRegion="polite" testID="entry-amount-error">
            {t(error === 'required' ? 'entry.amount.required' : 'entry.amount.invalid')}
          </Text>
        ) : amountMinor !== null ? (
          <Text variant="titleMedium" style={[styles.amountPreview, { color: accent }]} testID="entry-amount-preview">
            {formatAmount(amountMinor, moneyFormat, { alwaysShowFraction: true })}
          </Text>
        ) : (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('entry.amount.hint')}
          </Text>
        )}
      </Pressable>

      {locked ? null : (
        <View style={styles.chips}>
          {QUICK_AMOUNTS_MINOR.map((taka) => {
            const minor = scaleStep(taka, moneyFormat.currency);
            const label = formatAmount(minor, moneyFormat);
            return (
              <Chip
                key={minor}
                compact
                icon="plus"
                mode="outlined"
                accessibilityLabel={t('entry.amount.quick', { amount: label })}
                testID={`entry-amount-add-${taka / 100}`}
                onPress={() => onChange(addToAmount(value, minor))}>
                {label}
              </Chip>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  lockNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  amountCard: {
    borderWidth: 2,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 4,
  },
  amountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountSymbol: {
    fontSize: 36,
    lineHeight: 48,
    fontWeight: '700',
  },
  amountInput: {
    flex: 1,
    lineHeight: 56,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    paddingVertical: 4,
  },
  amountPreview: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  content: {
    padding: 16,
    gap: 20,
  },
  section: {
    gap: 8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dateButton: {
    justifyContent: 'flex-start',
    minHeight: 48,
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  saveContent: {
    minHeight: 52,
  },
});
