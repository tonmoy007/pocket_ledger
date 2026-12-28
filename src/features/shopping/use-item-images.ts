import { useCallback, useEffect, useState } from 'react';

import { useShoppingService } from '@/services/use-services';
import { useReloadOnShoppingChange } from '@/stores/shopping-store';

const NONE: ReadonlyMap<string, string> = new Map();

/** The user's own item photos by item id, for lists that do not read them already (D-296). A failed read only leaves the app's pictures. */
export function useItemImages(): ReadonlyMap<string, string> {
  const service = useShoppingService();
  const [images, setImages] = useState(NONE);
  const reload = useCallback(() => {
    service.images().then(setImages, () => undefined);
  }, [service]);
  useEffect(() => {
    reload();
  }, [reload]);
  useReloadOnShoppingChange(reload);
  return images;
}
