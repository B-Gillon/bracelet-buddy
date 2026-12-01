import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Theme } from '../constants/theme';
import { PatternConfig, DualGrid } from '../types/pattern';
import {
  listStartedPatterns,
  loadPattern,
  markBuildStarted,
  StartedPatternSummary,
  formatPatternNumber,
} from '../utils/patterns';
import { useBuildProgress } from '../hooks/useBuildProgress';
import PatternThumbnail from '../components/PatternThumbnail';
import BuildInstructionView from '../components/BuildInstructionViewV2';
import TraceableInstructionView from '../components/TraceableInstructionView';
import StripedInstructionView from '../components/StripedInstructionView';
import StripedTraceView from '../components/StripedTraceView';
import KnotLegend from '../components/KnotLegend';
import { stripedDiagram } from '../utils/stripedDiagram';
import { NO_BUILD, toDiagramData } from '../utils/solver/diagram';
import type { CellRef, UnresolvedReason } from '../utils/solver/types';
import { hasStripes, sizeLabel, unpaintedCount } from '../utils/stripeSections';
import { useBuildSnapshot } from '../hooks/useBuildSnapshot';
import { useProfile } from '../context/ProfileContext';
// TEMPORARY comparison switch (?solver=old) - remove after testing is approved.
import { USE_OLD_SOLVER, runOldCheck } from '../utils/oldSolverSwitch.TEMPORARY';
import { storageGet, storageSet, STORAGE_KEYS } from '../utils/storage';
import { tapTarget } from '../utils/tapTarget';

// Picker-mode card grid uses the same diamond-math-derived sizing as My
// Designs, so cards in both places stay visually consistent.
const CARD_GAP = 16;
const CARD_PADDING = 16;
const CARD_DIAMOND_SIZE = 12;
const CARD_MAX_COLS = 30;
const THUMBNAIL_WIDTH = CARD_MAX_COLS * CARD_DIAMOND_SIZE;
const CARD_WIDTH = THUMBNAIL_WIDTH + CARD_PADDING * 2;

const DETAIL_PREVIEW_WIDTH = 480;
// The "copy pattern data" debugging button is hidden.
const SHOW_DEBUG_COPY = false;
// Below this width the page uses narrower margins so nothing scrolls sideways.
const PHONE_WIDTH = 600;
const PHONE_PADDING = 12;

// Copy-to-clipboard for the Practice Tracing export block below and the
// debug pattern-data export - no clipboard package is installed in this
// project yet (see package.json), so this uses the web Clipboard API
// directly with an execCommand fallback for older browsers, rather than
// adding a new dependency for two debug-only buttons. Native (iOS/Android)
// has no code path here since both APIs are web-only - harmless no-op there.
async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the execCommand fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

// Added to the messages below for patterns without stripe rows.
const TRACE_OFFER = ' You can practice tracing it below.';
// What to say when a pattern couldn't be checked, by why it couldn't.
const UNRESOLVED_MESSAGES: Record<UnresolvedReason, { title: string; text: string }> = {
  load: {
    title: "We Couldn't Load the Pattern Checker",
    text: "We couldn't start the checker, so we can't say whether this pattern can be tied. Check your connection and open it again.",
  },
  timeout: {
    title: "This Pattern Couldn't Be Checked in Time",
    text: "Checking took too long, so we can't say whether this pattern can be tied. It may still be buildable.",
  },
  error: {
    title: 'Something Went Wrong While Checking',
    text: "The checker stopped unexpectedly, so we can't say whether this pattern can be tied. Opening it again may help.",
  },
};

// Cells for Design Center to highlight, and the grid they were found in.
export type ConflictHighlight = { cells: CellRef[]; gridKey: string };
export const highlightGridKey = (grid: DualGrid) => JSON.stringify([grid.main, grid.gap]);

// What "Yes, Build It!" (which already has the just-saved config/grid in
// memory) and a picker selection (which only has a clientId, and needs a
// fetch) both resolve to.
export type BuildTarget = {
  clientId: string;
  config?: PatternConfig;
  dualGrid?: DualGrid;
};

export default function BuildCenterScreen({
  target,
  onSelectPattern,
  onChoosePattern,
  onOpenInDesignCenter,
}: {
  target: BuildTarget | null;
  onSelectPattern: (clientId: string) => void;
  onChoosePattern: () => void;
  // Open-gate (see PATTERN-VALIDITY-PLAN.md section 4): a pattern that is
  // unfinished or cannot be tied can't be opened here - we send the user back
  // to the editor (via the same loader App.tsx already uses for "open from My
  // Designs"), with the conflict cells to highlight when there are some.
  onOpenInDesignCenter: (clientId: string, highlight?: ConflictHighlight) => void;
}) {
  const { user, loading: authLoading } = useAuth();
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);

  // Below this width, the split view stacks the two panels vertically
  // instead of side-by-side - two horizontal-scrolling panels each
  // fighting over half a phone screen was unusable (each panel needs its
  // own full width to scroll a wide diagram properly).
  const { width: windowWidth } = useWindowDimensions();
  const stackPanels = windowWidth < 900;
  const isPhone = windowWidth < PHONE_WIDTH;
  const previewWidth = isPhone ? windowWidth - PHONE_PADDING * 2 - 2 : DETAIL_PREVIEW_WIDTH;
  // Phone picker cards fill the screen; their diamonds shrink so a card still
  // shows the same CARD_MAX_COLS columns.
  const cardWidth = isPhone ? windowWidth - PHONE_PADDING * 2 : CARD_WIDTH;
  const cardDiamondSize = isPhone
    ? Math.min(CARD_DIAMOND_SIZE, (cardWidth - CARD_PADDING * 2 - 4) / CARD_MAX_COLS)
    : CARD_DIAMOND_SIZE;

  // Picker-mode list state - only patterns that have actually been opened
  // in Build Center before (see markBuildStarted below), not every saved
  // pattern. This is a "continue building" list, not a catalog to pick a
  // fresh pattern from - that happens via "Yes, Build It!" on the Save
  // modal instead.
  const [patterns, setPatterns] = useState<StartedPatternSummary[] | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  useEffect(() => {
    if (target || !user) return;
    let cancelled = false;
    (async () => {
      setListLoading(true);
      const { patterns: fetched, error } = await listStartedPatterns(user.id);
      if (cancelled) return;
      if (error) setListError(error);
      setPatterns(fetched);
      setListLoading(false);
    })();
    return () => { cancelled = true; };
  }, [target, user]);

  // Detail-mode pattern state. Skips the fetch entirely when the caller
  // ("Yes, Build It!") already handed over the just-saved config/grid -
  // that's not just an optimization, it also avoids a stale read in the
  // offline "saved on this device, will sync later" case, where the cloud
  // row may not reflect the save yet.
  const [detailConfig, setDetailConfig] = useState<PatternConfig | null>(target?.config ?? null);
  const [detailGrid, setDetailGrid] = useState<DualGrid | null>(target?.dualGrid ?? null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Row techniques + mark-done progress - loaded/saved independently of
  // config/dualGrid above (see hooks/useBuildProgress.ts), since it's a
  // separate, much smaller pair of columns that doesn't benefit from the
  // "already in memory from Yes, Build It!" optimization the grid data has.
  const {
    rowTechniques, buildProgress, markRowDone, undoRowDone, setRowTechnique, hasUnsavedChanges, saveNow,
    clearProgress, ready: progressReady,
  } = useBuildProgress(user, target?.clientId ?? null);

  // Open-gate. Build Center refuses unfinished patterns. Fully painted ones show
  // their saved build, or one from utils/solver/ in a web worker, which is then
  // saved (see hooks/useBuildSnapshot.ts).
  const unpainted = useMemo(
    () => (detailGrid ? unpaintedCount(detailGrid) : 0),
    [detailGrid]
  );
  const canCheck = !!detailGrid && !!detailConfig && unpainted === 0;

  const { profile, loading: profileLoading } = useProfile();
  const { result, buildGrid, changed, searching, restart, keep } = useBuildSnapshot({
    userId: user?.id ?? null,
    clientId: target?.clientId ?? null,
    grid: detailGrid,
    palette: detailConfig?.palette ?? null,
    // never a grid still held from another pattern
    enabled: !USE_OLD_SOLVER && canCheck && detailConfig?.id === target?.clientId,
    preferredSide: profile?.preferred_start_side ?? 'left',
    ready: progressReady && !profileLoading,
    markedRows: buildProgress.length,
    clearProgress,
  });
  // The painting that is drawn: the build's own after "Keep Current Build".
  const shownGrid = buildGrid ?? detailGrid;
  const striped = !!shownGrid && hasStripes(shownGrid);
  const stripedRows = useMemo(
    () => (shownGrid && result && striped ? stripedDiagram(shownGrid, result) : null),
    [shownGrid, result, striped]
  );

  // TEMPORARY (?solver=old): the old checks, run only with the switch on.
  const old = useMemo(
    () => (USE_OLD_SOLVER && detailGrid && detailConfig && canCheck
      ? runOldCheck(detailGrid, detailConfig.palette)
      : null),
    [detailGrid, detailConfig, canCheck]
  );

  const diagram = useMemo(
    () => (old ? old.diagram : shownGrid && result && !striped ? toDiagramData(shownGrid, result) : NO_BUILD),
    [old, shownGrid, result, striped]
  );
  // 'checking' until there is an answer.
  const status: 'checking' | 'valid' | 'invalid' | 'unresolved' = old
    ? old.familyAware.valid
      ? 'valid'
      : old.familyAware.renderData.stepLimitReached ? 'unresolved' : 'invalid'
    : result?.verdict ?? 'checking';

  function handleShowConflict() {
    if (!target || !detailGrid || !result) return;
    onOpenInDesignCenter(target.clientId, {
      cells: result.conflictCells,
      gridKey: highlightGridKey(detailGrid),
    });
  }

  // "Practice Tracing" split view (see chat) - a manual, unassisted twin
  // of this same diagram where every line starts blank and you fill it in
  // yourself, side by side with the real computed answer for comparison.
  // Guesses persist locally per-pattern (utils/storage.ts, same mechanism
  // buildProgress already uses) so leaving and coming back keeps your work.
  const [showTracePuzzle, setShowTracePuzzle] = useState(false);
  const [traceGuesses, setTraceGuesses] = useState<Record<string, string>>({});
  const [traceCopied, setTraceCopied] = useState(false);
  // The goal is working out the strings, so the arrows start hidden.
  const [showArrows, setShowArrows] = useState(false);

  async function handleCopyTraceGuesses() {
    const ok = await copyTextToClipboard(JSON.stringify(traceGuesses));
    if (ok) {
      setTraceCopied(true);
      setTimeout(() => setTraceCopied(false), 1500);
    }
  }

  // Debug-only export of the raw solver inputs for this pattern (see chat) -
  // lets the source dualGrid/palette be pulled straight from what's actually
  // driving the screen, instead of guessing at it or reconstructing it from
  // Supabase columns by hand.
  const [patternDataCopied, setPatternDataCopied] = useState(false);

  async function handleCopyPatternData() {
    if (!detailGrid || !detailConfig) return;
    const ok = await copyTextToClipboard(JSON.stringify({ palette: detailConfig.palette, dualGrid: detailGrid }));
    if (ok) {
      setPatternDataCopied(true);
      setTimeout(() => setPatternDataCopied(false), 1500);
    }
  }

  useEffect(() => {
    setShowArrows(false);
    if (!target?.clientId) return;
    let cancelled = false;
    (async () => {
      const saved = await storageGet<Record<string, string>>(STORAGE_KEYS.tracePuzzle(target.clientId));
      if (!cancelled) setTraceGuesses(saved ?? {});
    })();
    return () => { cancelled = true; };
  }, [target?.clientId]);

  function handleSetTraceGuess(key: string, color: string | null) {
    setTraceGuesses(prev => {
      const next = { ...prev };
      if (color == null) delete next[key];
      else next[key] = color;
      if (target?.clientId) storageSet(STORAGE_KEYS.tracePuzzle(target.clientId), next);
      return next;
    });
  }

  // The colors Practice Tracing offers: those of the start strings of the
  // solver's build, or every painted color where there is no build (still
  // checking, invalid or unresolved), in palette order.
  const tracePalette = useMemo(() => {
    if (!detailGrid || !detailConfig) return [];
    let colors: (string | null)[];
    if (old) {
      // TEMPORARY (?solver=old): Row 1's colors, as before. dualGrid.main is
      // [widthIndex][lengthIndex], so row 1 is main[r][0].
      colors = detailGrid.main.map(row => row[0] ?? null);
    } else if (result?.build) {
      colors = result.build.start;
    } else {
      const painted = new Set([
        ...detailGrid.main.flat(), ...detailGrid.gap.flat(), ...(detailGrid.stripes ?? []).map(s => s.color),
      ]);
      colors = [...detailConfig.palette.filter(c => painted.has(c)), ...painted];
    }
    return Array.from(new Set(colors.filter((c): c is string => c != null)));
  }, [detailGrid, detailConfig, old, result]);

  // Guards against losing progress on a real page close/refresh - only
  // fires while there's a genuine unsaved change sitting in the (brief)
  // debounce window or a failed save, not on every render.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  // Same guard for in-app navigation away from this page (the "Choose a
  // Different Pattern" link), since beforeunload only covers a real
  // browser close/refresh.
  const handleChoosePattern = useCallback(() => {
    if (hasUnsavedChanges && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      const leave = window.confirm('You have unsaved build progress. Leave without saving?');
      if (!leave) return;
    }
    onChoosePattern();
  }, [hasUnsavedChanges, onChoosePattern]);

  useEffect(() => {
    if (!target) {
      setDetailConfig(null);
      setDetailGrid(null);
      setDetailError(null);
      return;
    }
    if (!user) return;

    if (target.config && target.dualGrid) {
      setDetailConfig(target.config);
      setDetailGrid(target.dualGrid);
      setDetailError(null);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    (async () => {
      const { config, dualGrid, error } = await loadPattern(user.id, target.clientId);
      if (cancelled) return;
      setDetailLoading(false);
      if (error || !config || !dualGrid) {
        setDetailError(error ?? 'Could not load this pattern.');
        return;
      }
      setDetailConfig(config);
      setDetailGrid(dualGrid);
    })();
    return () => { cancelled = true; };
  }, [target, user]);

  // Opening a pattern's Build Center page IS what "started" means, however the
  // page was reached - but an unfinished pattern is refused, so it is not
  // marked. Idempotent server-side (only the first call writes anything).
  useEffect(() => {
    if (user && target && canCheck) markBuildStarted(user.id, target.clientId);
  }, [user, target, canCheck]);

  if (authLoading) {
    return (
      <View style={s.container}>
        <Text style={s.subtitle}>Loading...</Text>
      </View>
    );
  }

  if (!user) {
    return (
      <View style={s.container}>
        <Text style={s.title}>Build Center</Text>
        <Text style={s.subtitle}>Sign in from the Home page to build one of your saved patterns.</Text>
      </View>
    );
  }

  // Detail mode: a specific pattern was chosen (or just saved).
  if (target) {
    return (
      <ScrollView contentContainerStyle={[s.container, showTracePuzzle && s.containerWide, isPhone && s.containerPhone]}>
        <View style={s.topRow}>
          <TouchableOpacity {...tapTarget()} onPress={handleChoosePattern}>
            <Text style={s.backLink}>← Choose a Different Pattern</Text>
          </TouchableOpacity>

          <TouchableOpacity {...tapTarget()}
            style={[s.saveBtn, !hasUnsavedChanges && s.saveBtnDisabled]}
            disabled={!hasUnsavedChanges}
            onPress={saveNow}
          >
            <Text style={[s.saveBtnTxt, !hasUnsavedChanges && s.saveBtnTxtDisabled]}>
              {hasUnsavedChanges ? 'Save Progress' : 'Saved'}
            </Text>
          </TouchableOpacity>
        </View>

        {detailLoading && <Text style={s.subtitle}>Loading your pattern...</Text>}
        {detailError && <Text style={s.errorTxt}>{detailError}</Text>}

        {detailConfig && detailGrid && (
          <>
            <Text style={s.title}>{detailConfig.name}</Text>
            <Text style={s.subtitle}>
              {sizeLabel(detailConfig.cols, detailConfig.rows, shownGrid?.stripes)} - {detailConfig.colorCount} colors
            </Text>

            {/* TEMPORARY (?solver=old): the old checker's family label. */}
            {old && (
              <Text style={s.familyLabel}>
                {old.familyAware.source === 'diagonal'
                  ? `🧵 Solved via diagonal fast path (direction: ${old.familyAware.direction}, ${old.familyAware.searchSteps} steps)`
                  : `Pattern family: none (${old.familyAware.reason})`}
              </Text>
            )}

            {SHOW_DEBUG_COPY && (
              <TouchableOpacity style={s.debugCopyBtn} onPress={handleCopyPatternData}>
                <Text style={s.debugCopyBtnTxt}>
                  {patternDataCopied ? 'Copied!' : '📋 Copy dualGrid + palette (debug)'}
                </Text>
              </TouchableOpacity>
            )}

            {buildGrid && <Text style={s.earlierLine}>Showing your earlier painting.</Text>}

            <View style={s.previewWrapper}>
              <PatternThumbnail
                dualGrid={shownGrid!}
                fitWidth={previewWidth}
                dimmedInstructionRows={new Set(buildProgress)}
              />
            </View>

            {unpainted > 0 ? (
              // Unfinished: no diagram and no Practice Tracing.
              <View style={s.blockedWrapper}>
                <Text style={s.blockedTitle}>Finish Painting First</Text>
                <Text style={s.blockedText}>
                  {unpainted === 1
                    ? 'This pattern still has 1 unpainted cell. Paint it, then open it here.'
                    : `This pattern still has ${unpainted} unpainted cells. Paint all of them, including the half-diamonds around the edges, then open it here.`}
                </Text>
                <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={() => onOpenInDesignCenter(target.clientId)}>
                  <Text style={s.blockedBtnTxt}>Back to Design Center</Text>
                </TouchableOpacity>
              </View>
            ) : changed ? (
              <View style={s.blockedWrapper}>
                <Text style={s.blockedTitle}>This Pattern Changed</Text>
                <Text style={s.blockedText}>Restart the build? Marked rows will be cleared.</Text>
                <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={restart}>
                  <Text style={s.blockedBtnTxt}>Restart Build</Text>
                </TouchableOpacity>
                <TouchableOpacity {...tapTarget(undefined, 5)} style={s.tracePuzzleToggle} onPress={keep}>
                  <Text style={s.tracePuzzleToggleTxt}>Keep Current Build</Text>
                </TouchableOpacity>
              </View>
            ) : !showTracePuzzle ? (
              status === 'checking' ? (
                <Text style={s.subtitle}>Loading your pattern...</Text>
              ) : status === 'unresolved' ? (
                // A time limit or failure, NOT a proven contradiction, so no
                // button back to the editor.
                old ? (
                  // TEMPORARY (?solver=old): the old message.
                  <View style={s.blockedWrapper}>
                    <Text style={s.blockedTitle}>This Pattern Couldn't Be Fully Checked</Text>
                    <Text style={s.blockedText}>
                      This pattern is complex enough that we couldn't finish checking it - it
                      might still be buildable, we just can't confirm it yet. You can practice
                      tracing it by hand below in the meantime.
                    </Text>
                  </View>
                ) : (
                  <View style={s.blockedWrapper}>
                    <Text style={s.blockedTitle}>{UNRESOLVED_MESSAGES[result?.reason ?? 'error'].title}</Text>
                    <Text style={s.blockedText}>
                      {UNRESOLVED_MESSAGES[result?.reason ?? 'error'].text}
                      {striped ? '' : TRACE_OFFER}
                    </Text>
                  </View>
                )
              ) : status === 'invalid' ? (
                old ? (
                  // TEMPORARY (?solver=old): the old blocked message.
                  <View style={s.blockedWrapper}>
                    <Text style={s.blockedTitle}>This Pattern Can't Be Opened Yet</Text>
                    <Text style={s.blockedText}>
                      This pattern can't be opened yet - it has a knotting conflict that needs to be
                      fixed in Design Center first. You can still practice tracing it by hand below,
                      though - that doesn't require it to be fully valid.
                    </Text>
                    <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={() => onOpenInDesignCenter(target.clientId)}>
                      <Text style={s.blockedBtnTxt}>Fix in Design Center</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={s.blockedWrapper}>
                    <Text style={s.blockedTitle}>This Pattern Can't Be Tied As Painted</Text>
                    {searching ? (
                      // proven, with the cells to highlight still being looked for
                      <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={() => onOpenInDesignCenter(target.clientId)}>
                        <Text style={s.blockedBtnTxt}>Back to Design Center</Text>
                      </TouchableOpacity>
                    ) : !striped && result && result.conflictCells.length > 0 ? (
                      <>
                        <Text style={s.blockedText}>
                          {result.conflictCells.length === 1
                            ? 'No build can match the highlighted cell. Change it, then open it here again. There may be other conflicts.'
                            : `No build can match all ${result.conflictCells.length} highlighted cells at once. Change at least one of them, then open it here again. There may be other conflicts.`}
                        </Text>
                        <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={handleShowConflict}>
                          <Text style={s.blockedBtnTxt}>Show Me in Design Center</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <Text style={s.blockedText}>
                          {striped
                            ? "We couldn't find a way to tie this pattern. Conflicts can't be highlighted yet for patterns with stripes."
                            : "We couldn't find a way to tie this pattern, and couldn't pin down which cells are responsible in time."}
                        </Text>
                        <TouchableOpacity {...tapTarget(undefined, 5)} style={s.blockedBtn} onPress={() => onOpenInDesignCenter(target.clientId)}>
                          <Text style={s.blockedBtnTxt}>Back to Design Center</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                )
              ) : (
                <>
                  {result?.notice.applies && (
                    <View style={s.notice}>
                      <Text style={s.blockedText}>
                        {result.notice.unproven
                          ? 'Some ends will look different from your painting.'
                          : 'No build can match all of the painted end half-diamonds. Some ends will look different from your painting.'}
                      </Text>
                    </View>
                  )}
                  {striped ? (
                    <>
                      <View style={s.notice}>
                        <Text style={s.blockedText}>
                          This pattern can be tied.
                        </Text>
                      </View>
                      {stripedRows && (
                        <StripedInstructionView
                          diagram={stripedRows}
                          buildProgress={buildProgress}
                          onMarkRowDone={markRowDone}
                          onUndoRowDone={undoRowDone}
                        />
                      )}
                    </>
                  ) : (
                    <BuildInstructionView
                      dualGrid={shownGrid!}
                      palette={detailConfig.palette}
                      diagram={diagram}
                      rowTechniques={rowTechniques}
                      buildProgress={buildProgress}
                      onMarkRowDone={markRowDone}
                      onUndoRowDone={undoRowDone}
                      onSetRowTechnique={setRowTechnique}
                    />
                  )}
                </>
              )
            ) : null}

            {/* Practice Tracing toggle - deliberately available even when the
                pattern is blocked above (that's the whole point: working
                through a pattern that's currently too hard to build, by
                hand, side by side with the real computed answer). */}
            {unpainted === 0 && !changed && (
              <TouchableOpacity {...tapTarget()}
                style={s.tracePuzzleToggle}
                onPress={() => setShowTracePuzzle(v => !v)}
              >
                <Text style={s.tracePuzzleToggleTxt}>
                  {showTracePuzzle ? '← Hide Practice Tracing' : '✏️ Practice Tracing (Split View)'}
                </Text>
              </TouchableOpacity>
            )}

            {showTracePuzzle && unpainted === 0 && !changed && (
              <>
                <View style={s.tracePuzzleSharedHeader}>
                  <Text style={s.splitPaneLabel}>
                    {tracePalette.length}{' '}
                    {!old && (status === 'invalid' || status === 'unresolved') ? 'painted' : 'starting'}{' '}
                    color{tracePalette.length === 1 ? '' : 's'}:
                  </Text>
                  <View style={s.tracePuzzleSwatchRow}>
                    {tracePalette.map(c => (
                      <View key={c} style={[s.tracePuzzleSwatch, { backgroundColor: c }]} />
                    ))}
                  </View>
                </View>
                {(stripedRows || Object.keys(diagram.knots ?? {}).length > 0) && (
                  <TouchableOpacity
                    style={[s.arrowsToggle, showArrows && s.arrowsToggleOn]}
                    onPress={() => setShowArrows(v => !v)}
                    accessibilityRole="button"
                    aria-pressed={showArrows}
                    {...tapTarget()}
                  >
                    <Text style={[s.tracePuzzleToggleTxt, showArrows && s.arrowsToggleTxtOn]}>Show arrows</Text>
                  </TouchableOpacity>
                )}
                {showArrows && (stripedRows
                  ? stripedRows.rows.some(r => r.kind === 'knots')
                  : Object.keys(diagram.knots ?? {}).length > 0) && <KnotLegend />}
                <View style={[s.splitView, stackPanels && s.splitViewStacked]}>
                  <View style={s.splitPane}>
                    <Text style={s.splitPaneLabel}>
                      {striped
                        ? 'Your guesses: tap a line to color it. On a stripe row, tap the end you think leads.'
                        : 'Your guesses (tap a line to color it)'}
                    </Text>
                    {striped ? (
                      <StripedTraceView
                        grid={shownGrid!}
                        guesses={traceGuesses}
                        onSetGuess={handleSetTraceGuess}
                        palette={tracePalette}
                        reveal={showArrows ? stripedRows : null}
                      />
                    ) : (
                      <TraceableInstructionView
                        dualGrid={shownGrid!}
                        guesses={traceGuesses}
                        onSetGuess={handleSetTraceGuess}
                        palette={tracePalette}
                        knots={showArrows ? diagram.knots : undefined}
                      />
                    )}
                  </View>
                  {/* The real computed answer is desktop-only - on a phone-
                      width screen, showing two panels (even stacked) meant
                      constant scrolling just to compare them; here, only
                      the editable side is worth showing at all. */}
                  {!stackPanels && (
                    <View style={s.splitPane}>
                      <Text style={s.splitPaneLabel}>The real computed answer</Text>
                      {status === 'checking' ? (
                        <Text style={s.subtitle}>Loading your pattern...</Text>
                      ) : striped ? (
                        stripedRows && (
                          <StripedInstructionView
                            diagram={stripedRows}
                            buildProgress={[]}
                            onMarkRowDone={() => {}}
                            onUndoRowDone={() => {}}
                            hideHeader
                          />
                        )
                      ) : (
                        <ScrollView horizontal>
                          <BuildInstructionView
                            dualGrid={shownGrid!}
                            palette={detailConfig.palette}
                            diagram={diagram}
                            rowTechniques={rowTechniques}
                            buildProgress={[]}
                            onMarkRowDone={() => {}}
                            onUndoRowDone={() => {}}
                            hideHeader
                          />
                        </ScrollView>
                      )}
                    </View>
                  )}
                </View>
              </>
            )}

            {showTracePuzzle && unpainted === 0 && !changed && Object.keys(traceGuesses).length > 0 && (
              <View style={s.exportWrapper}>
                <View style={s.exportHeaderRow}>
                  <Text style={s.exportLabel}>
                    Paste this to share what you traced (for review, not needed to keep working)
                  </Text>
                  <TouchableOpacity {...tapTarget()} style={s.copyBtn} onPress={handleCopyTraceGuesses}>
                    <Text style={s.copyBtnTxt}>{traceCopied ? 'Copied!' : 'Copy'}</Text>
                  </TouchableOpacity>
                </View>
                <Text selectable style={s.exportText}>
                  {JSON.stringify(traceGuesses)}
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
    );
  }

  // Picker mode: no pattern chosen yet.
  return (
    <ScrollView contentContainerStyle={[s.container, isPhone && s.containerPhone]}>
      <Text style={s.title}>Build Center</Text>
      <Text style={s.subtitle}>Pick up where you left off on a bracelet you've started building.</Text>

      {listLoading && <Text style={s.subtitle}>Loading your patterns...</Text>}
      {listError && <Text style={s.errorTxt}>{listError}</Text>}
      {!listLoading && patterns && patterns.length === 0 && (
        <Text style={s.subtitle}>
          You haven't started building any patterns yet. Save a pattern in the Design Center, then
          choose "Yes, Build It!" to start.
        </Text>
      )}

      <View style={[s.grid, (patterns?.length ?? 0) < 3 && s.gridCentered]}>
        {(patterns ?? []).map(p => (
          <TouchableOpacity
            key={p.clientId}
            style={[s.card, { width: cardWidth }]}
            onPress={() => onSelectPattern(p.clientId)}
          >
            <View style={s.thumbnailWrapper}>
              <PatternThumbnail
                dualGrid={{ main: p.gridMain, gap: p.gridGap }}
                diamondSize={cardDiamondSize}
                maxCols={CARD_MAX_COLS}
              />
            </View>
            <View style={s.cardTopRow}>
              <Text style={s.cardName} numberOfLines={1}>{p.name}</Text>
              <Text style={s.cardNumber}>#{formatPatternNumber(p.displayNumber)}</Text>
            </View>
            <Text style={s.cardMetaTxt}>{sizeLabel(p.cols, p.rows, p.stripes)}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    container: { flex: 1, padding: 40, maxWidth: 960, width: '100%', alignSelf: 'center', gap: 4 },
    containerWide: { maxWidth: 1600 },
    containerPhone: { padding: PHONE_PADDING },
    title:     { fontSize: 26, fontWeight: '700', color: theme.text, marginBottom: 4, textAlign: 'center' },
    subtitle:  { fontSize: 13, color: theme.textFaint, textAlign: 'center', marginBottom: 12 },
    errorTxt:  { fontSize: 12, color: theme.danger, textAlign: 'center', marginBottom: 12 },
    backLink:  { fontSize: 13, color: theme.purple, fontWeight: '600' },

    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
    saveBtn: {
      borderWidth: 1.5,
      borderColor: theme.purple,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 14,
      backgroundColor: theme.purple,
    },
    saveBtnDisabled: { borderColor: theme.border, backgroundColor: theme.surfaceMuted },
    saveBtnTxt: { fontSize: 13, fontWeight: '700', color: theme.textOnPurple },
    saveBtnTxtDisabled: { color: theme.textFaint },

    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_GAP },
    gridCentered: { justifyContent: 'center' },
    card: {
      width: CARD_WIDTH,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: CARD_PADDING,
      backgroundColor: theme.surfaceMuted,
      gap: 8,
    },
    thumbnailWrapper: {
      height: 120,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    cardTopRow:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    cardName:    { fontSize: 15, fontWeight: '700', color: theme.text, flexShrink: 1 },
    cardNumber:  { fontSize: 12, fontWeight: '600', color: theme.textFaint },
    cardMetaTxt: { fontSize: 12, color: theme.textSubtle },

    previewWrapper: { alignItems: 'center', marginVertical: 20 },

    familyLabel: {
      alignSelf: 'center',
      fontSize: 12,
      fontWeight: '600',
      color: theme.textFaint,
      marginBottom: 8,
      textAlign: 'center',
    },

    earlierLine: { fontSize: 13, color: theme.textSubtle, textAlign: 'center', fontStyle: 'italic' },
    debugCopyBtn: {
      alignSelf: 'center',
      marginTop: 8,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 6,
      paddingVertical: 4,
      paddingHorizontal: 10,
      backgroundColor: theme.surfaceMuted,
    },
    debugCopyBtnTxt: { fontSize: 11, fontWeight: '600', color: theme.textFaint },

    blockedWrapper: {
      alignItems: 'center',
      gap: 10,
      maxWidth: 480,
      alignSelf: 'center',
      borderWidth: 1,
      borderColor: theme.danger,
      borderRadius: 12,
      padding: 20,
      backgroundColor: theme.surfaceMuted,
    },
    blockedTitle: { fontSize: 16, fontWeight: '700', color: theme.text, textAlign: 'center' },
    blockedText:  { fontSize: 13, color: theme.textSubtle, textAlign: 'center', lineHeight: 19 },
    blockedBtn:   { borderRadius: 8, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: theme.purple },
    blockedBtnTxt:{ fontSize: 13, fontWeight: '700', color: theme.textOnPurple },

    notice: {
      alignSelf: 'center',
      maxWidth: 480,
      marginBottom: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
    },

    tracePuzzleToggle: {
      alignSelf: 'center',
      marginTop: 20,
      marginBottom: 12,
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.border,
    },
    tracePuzzleToggleTxt: { fontSize: 13, fontWeight: '700', color: theme.text },
    arrowsToggle: {
      alignSelf: 'center', marginBottom: 12, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 8,
      borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceMuted,
    },
    arrowsToggleOn: { borderColor: theme.purple, backgroundColor: theme.purpleTint },
    arrowsToggleTxtOn: { color: theme.purple },

    splitView: { flexDirection: 'row', gap: 16, width: '100%' },
    splitViewStacked: { flexDirection: 'column', gap: 24 },
    splitPane: { flex: 1, minWidth: 0, alignItems: 'center' },
    splitPaneLabel: { fontSize: 12, fontWeight: '700', color: theme.textMuted, marginBottom: 8, textAlign: 'center' },

    tracePuzzleSharedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 10 },
    tracePuzzleSwatchRow: { flexDirection: 'row', gap: 4 },
    tracePuzzleSwatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: theme.border },

    exportWrapper: {
      marginTop: 20,
      padding: 12,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.border,
    },
    exportHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
    exportLabel: { flex: 1, fontSize: 12, fontWeight: '700', color: theme.textMuted },
    copyBtn: {
      borderWidth: 1,
      borderColor: theme.purple,
      borderRadius: 6,
      paddingVertical: 4,
      paddingHorizontal: 12,
      backgroundColor: theme.purple,
    },
    copyBtnTxt: { fontSize: 12, fontWeight: '700', color: theme.textOnPurple },
    exportText: { fontSize: 11, color: theme.textSubtle, fontFamily: 'monospace' },
  });
}
