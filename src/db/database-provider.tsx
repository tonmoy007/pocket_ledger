import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { openAppDatabase, type AppDatabase } from './database';
import { describeInitError } from './errors';

type DatabaseState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly database: AppDatabase }
  | { readonly status: 'error'; readonly error: unknown };

const DatabaseContext = createContext<AppDatabase | null>(null);

interface DatabaseProviderProps {
  children: ReactNode;
  renderLoading: () => ReactNode;
  renderError: (error: unknown, retry: () => void) => ReactNode;
}

/** Opens the encrypted database once and only renders children when it is ready. */
export function DatabaseProvider({ children, renderLoading, renderError }: DatabaseProviderProps) {
  const [state, setState] = useState<DatabaseState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let opened: AppDatabase | null = null;
    openAppDatabase().then(
      (database) => {
        opened = database;
        if (cancelled) {
          void database.close();
          return;
        }
        setState({ status: 'ready', database });
      },
      (error: unknown) => {
        if (__DEV__) console.warn(`[db] open failed: ${describeInitError(error)}`);
        if (!cancelled) setState({ status: 'error', error });
      },
    );
    return () => {
      cancelled = true;
      if (opened) void opened.close();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  switch (state.status) {
    case 'loading':
      return renderLoading();
    case 'error':
      return renderError(state.error, retry);
    case 'ready':
      return <DatabaseContext.Provider value={state.database}>{children}</DatabaseContext.Provider>;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

export function useDatabase(): AppDatabase {
  const database = useContext(DatabaseContext);
  if (!database) {
    throw new Error('useDatabase must be used inside a ready DatabaseProvider');
  }
  return database;
}
