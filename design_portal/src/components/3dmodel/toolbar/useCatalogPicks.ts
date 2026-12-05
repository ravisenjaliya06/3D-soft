import { useCallback, useState } from 'react';

const FAVOURITE_KEY = 'phinx-catalog-favourites';
const RECENT_KEY = 'phinx-catalog-recent';
const MAX_RECENT = 12;

export type CatalogTab = 'all' | 'favourite' | 'recent';

const read = (key: string): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const write = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the list just won't be remembered.
  }
};

/** Favourite and recently picked catalogue items, remembered in this browser. */
export function useCatalogPicks() {
  const [tab, setTab] = useState<CatalogTab>('all');
  const [favourites, setFavourites] = useState<string[]>(() => read(FAVOURITE_KEY));
  const [recent, setRecent] = useState<string[]>(() => read(RECENT_KEY));

  const toggleFavourite = useCallback((id: string) => {
    setFavourites((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [id, ...list];
      write(FAVOURITE_KEY, next);
      return next;
    });
  }, []);

  const addRecent = useCallback((id: string) => {
    setRecent((list) => {
      const next = [id, ...list.filter((x) => x !== id)].slice(0, MAX_RECENT);
      write(RECENT_KEY, next);
      return next;
    });
  }, []);

  /** The items of the open tab; "recent" is newest first. */
  const applyTab = <T extends { id: string }>(items: T[]): T[] => {
    if (tab === 'favourite') return items.filter((i) => favourites.includes(i.id));
    if (tab === 'recent') {
      return items
        .filter((i) => recent.includes(i.id))
        .sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
    }
    return items;
  };

  return { tab, setTab, favourites, toggleFavourite, addRecent, applyTab };
}
