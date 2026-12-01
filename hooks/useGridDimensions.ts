import { Dispatch, SetStateAction } from 'react';
import { DualGrid, PatternConfig } from '../types/pattern';
import { shiftStripes, clampStripes } from '../utils/stripes';
import type { Growth } from '../utils/sizeLimits';

// Row/column resize operations for BuildScreen - each one pushes an undo
// step, mutates dualGrid (adding a row/column of blanks, or trimming one),
// and updates config.rows/cols via onConfigChange in the same call, so the
// grid's actual shape and the persisted config never drift apart. Purely
// mechanical - pulled out of BuildScreen.tsx to keep the screen focused on
// tool/selection logic. Not a "real" hook (no internal state/effects) - the
// use* name is just for consistency with how BuildScreen calls it.
export function useGridDimensions(
  config: PatternConfig,
  onConfigChange: (config: PatternConfig) => void,
  setDualGrid: Dispatch<SetStateAction<DualGrid>>,
  pushHistory: (snapshot?: DualGrid) => void,
  // which adds the size limit allows (the unused BuildScreenOLD has no limit)
  growth: Growth = { width: true, lengthLeft: true, lengthRight: true }
) {
  function addRowTop() {
    if (!growth.width) return;
    pushHistory();
    const newMainRow = Array.from({ length: config.cols }, (): null => null);
    const newGapRow  = Array.from({ length: config.cols + 1 }, (): null => null);
    setDualGrid(prev => ({ ...prev, main: [newMainRow, ...prev.main], gap: [newGapRow, ...prev.gap] }));
    onConfigChange({ ...config, rows: config.rows + 1, updatedAt: Date.now() });
  }

  function removeRowTop() {
    if (config.rows <= 1) return;
    pushHistory();
    setDualGrid(prev => ({ ...prev, main: prev.main.slice(1), gap: prev.gap.slice(1) }));
    onConfigChange({ ...config, rows: config.rows - 1, updatedAt: Date.now() });
  }

  function addRowBottom() {
    if (!growth.width) return;
    pushHistory();
    const newMainRow = Array.from({ length: config.cols }, (): null => null);
    const newGapRow  = Array.from({ length: config.cols + 1 }, (): null => null);
    setDualGrid(prev => ({ ...prev, main: [...prev.main, newMainRow], gap: [...prev.gap, newGapRow] }));
    onConfigChange({ ...config, rows: config.rows + 1, updatedAt: Date.now() });
  }

  function removeRowBottom() {
    if (config.rows <= 1) return;
    pushHistory();
    setDualGrid(prev => ({ ...prev, main: prev.main.slice(0, -1), gap: prev.gap.slice(0, -1) }));
    onConfigChange({ ...config, rows: config.rows - 1, updatedAt: Date.now() });
  }

  function increaseLength() {
    if (!growth.lengthRight) return;
    pushHistory();
    setDualGrid(prev => ({
      ...prev,
      main: prev.main.map(row => [...row, null]),
      gap:  prev.gap.map(row => [...row, null]),
    }));
    onConfigChange({ ...config, cols: config.cols + 1, updatedAt: Date.now() });
  }

  function decreaseLength() {
    if (config.cols <= 1) return;
    pushHistory();
    setDualGrid(prev => ({
      ...prev,
      main: prev.main.map(row => row.slice(0, -1)),
      gap:  prev.gap.map(row => row.slice(0, -1)),
      ...(prev.stripes && { stripes: clampStripes(prev, config.cols - 1) }),
    }));
    onConfigChange({ ...config, cols: config.cols - 1, updatedAt: Date.now() });
  }

  function addColumnLeft() {
    if (!growth.lengthLeft) return;
    pushHistory();
    setDualGrid(prev => ({
      ...prev,
      main: prev.main.map(row => [null, ...row]),
      gap:  prev.gap.map(row => [null, ...row]),
      ...(prev.stripes && { stripes: shiftStripes(prev, 1) }),
    }));
    onConfigChange({ ...config, cols: config.cols + 1, updatedAt: Date.now() });
  }

  function removeColumnLeft() {
    if (config.cols <= 1) return;
    pushHistory();
    setDualGrid(prev => ({
      ...prev,
      main: prev.main.map(row => row.slice(1)),
      gap:  prev.gap.map(row => row.slice(1)),
      ...(prev.stripes && { stripes: shiftStripes(prev, -1) }),
    }));
    onConfigChange({ ...config, cols: config.cols - 1, updatedAt: Date.now() });
  }

  return {
    addRowTop, removeRowTop, addRowBottom, removeRowBottom,
    increaseLength, decreaseLength, addColumnLeft, removeColumnLeft,
  };
}
