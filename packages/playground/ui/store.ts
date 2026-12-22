/** A small store: one object of state, and components that follow the parts they read. */

import { useEffect, useState } from "preact/hooks";

export interface Store<T> {
  get(): T;
  set(update: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(update) {
      state = { ...state, ...(typeof update === "function" ? update(state) : update) };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The part of the state a component reads. It renders again when that part changes. */
export function useStore<T, S>(store: Store<T>, select: (state: T) => S): S {
  const [selected, setSelected] = useState(() => select(store.get()));
  useEffect(() => {
    const update = (): void => {
      setSelected(() => select(store.get()));
    };
    update();
    return store.subscribe(update);
    // The selector reads only the store: following a new one on every render would never settle.
  }, [store]);
  return selected;
}
