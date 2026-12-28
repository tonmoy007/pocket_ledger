import { useCallback, useEffect, useState } from 'react';

import type { MoneyPlace, MoneyPlaceKind } from '@/domain/habit/pocket-check';
import type { TransactionType } from '@/domain/transaction/transaction';
import type { WalletChoices } from '@/services/wallet-service';
import { useWalletService } from '@/services/use-services';

import type { WalletDraft } from './wallet-dialog';

export interface WalletChoice {
  readonly places: readonly MoneyPlace[];
  /** False until the wallets are read; a form without them still saves, as "Not set". */
  readonly ready: boolean;
  /** The chosen wallet, or the preselected one; null is "Not set". */
  readonly value: string | null;
  choose(placeId: string | null): void;
  /** Creates a wallet and chooses it. False when it could not be saved. */
  add(wallet: WalletDraft): Promise<boolean>;
}

/**
 * The wallets of a form (D-263). A new entry starts with the last used one for its type, until the
 * user picks another or none. `initial` is what the form opened with: undefined means nothing was
 * said, so the last used one is offered; null means "Not set" on purpose, as when editing. `keepId` is
 * a wallet the entry already names, valid even when it was removed since. `billId` starts with the
 * wallet that paid that bill last time. `usualId` is the wallet usual for what is typed (D-275); it
 * goes before the last used one.
 */
export function useWalletChoice(
  type: TransactionType,
  {
    initial,
    keepId,
    billId,
    usualId,
  }: { readonly initial?: string | null; readonly keepId?: string; readonly billId?: string; readonly usualId?: string | null } = {},
): WalletChoice {
  const service = useWalletService();
  const [choices, setChoices] = useState<WalletChoices | null>(null);
  const [chosen, setChosen] = useState<string | null | undefined>(initial);

  useEffect(() => {
    let cancelled = false;
    service.choices(type, billId).then(
      (found) => {
        if (!cancelled) setChoices(found);
      },
      () => {
        // Wallets are optional: the entry can always be saved without one.
        if (!cancelled) setChoices({ places: [], suggestedId: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [service, type, billId]);

  const add = useCallback(
    async (wallet: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind }) => {
      try {
        const place = await service.addWallet(wallet);
        setChoices((current) => ({ places: [...(current?.places ?? []), place], suggestedId: current?.suggestedId ?? null }));
        setChosen(place.id);
        return true;
      } catch {
        return false;
      }
    },
    [service],
  );

  const places = choices?.places ?? [];
  // A wallet removed since the form's starting values were made is no choice.
  const known = chosen == null || choices === null || chosen === keepId || places.some((place) => place.id === chosen);
  return {
    places,
    ready: choices !== null,
    value: chosen === undefined || !known ? (places.find((place) => place.id === usualId)?.id ?? choices?.suggestedId ?? null) : chosen,
    choose: setChosen,
    add,
  };
}
