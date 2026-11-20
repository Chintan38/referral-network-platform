'use client';

import { useCallback, useRef, useState } from 'react';

const LIMIT = 100;
/** Changes closer together than this (dragging a slider, typing) undo as one step. */
const MERGE_MS = 600;

export interface History<T> {
  value: T;
  set: (next: T) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Replaces the value and forgets the history (after loading). */
  reset: (value: T) => void;
}

/** Undo and redo for an immutable value. */
export function useHistory<T>(initial: T): History<T> {
  const [state, setState] = useState<{ past: T[]; present: T; future: T[] }>({
    past: [],
    present: initial,
    future: [],
  });
  const lastChange = useRef(0);

  const set = useCallback((next: T) => {
    const now = Date.now();
    const merge = now - lastChange.current < MERGE_MS;
    lastChange.current = now;
    setState((s) => ({
      past: merge && s.past.length > 0 ? s.past : [...s.past, s.present].slice(-LIMIT),
      present: next,
      future: [],
    }));
  }, []);

  const undo = useCallback(() => {
    lastChange.current = 0;
    setState((s) =>
      s.past.length === 0
        ? s
        : {
            past: s.past.slice(0, -1),
            present: s.past[s.past.length - 1]!,
            future: [s.present, ...s.future],
          },
    );
  }, []);

  const redo = useCallback(() => {
    lastChange.current = 0;
    setState((s) =>
      s.future.length === 0
        ? s
        : { past: [...s.past, s.present], present: s.future[0]!, future: s.future.slice(1) },
    );
  }, []);

  const reset = useCallback((value: T) => {
    lastChange.current = 0;
    setState({ past: [], present: value, future: [] });
  }, []);

  return {
    value: state.present,
    set,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    reset,
  };
}
