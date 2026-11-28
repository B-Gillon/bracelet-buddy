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
import { computeFamilyAwareValidity } from '../utils/familyAwareValidity';
import { storageGet, storageSet, STORAGE_KEYS } from '../utils/storage';

// Picker-mode card grid uses the same diamond-math-derived sizing as My
// Designs, so cards in both places stay visually consistent.
const CARD_GAP = 16;
const CARD_PADDING = 16;
const CARD_DIAMOND_SIZE = 12;
const CARD_MAX_COLS = 30;
const THUMBNAIL_WIDTH = CARD_MAX_COLS * CARD_DIAMOND_SIZE;
const CARD_WIDTH = THUMBNAIL_WIDTH + CARD_PADDING * 2;

const DETAIL_PREVIEW_WIDTH = 480;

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
  // Open-gate (see PATTERN-VALIDITY-PLAN.md section 4): a pattern with a
  // genuine knotting contradiction can't be opened here at all - instead of
  // showing broken/ambiguous instructions, we hard-block and send the user
  // back to Design Center (via the same loader App.tsx already uses for "open
  // from My Designs") to fix it first.
  onOpenInDesignCenter: (clientId: string) => void;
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
  const { rowTechniques, buildProgress, markRowDone, undoRowDone, setRowTechnique, hasUnsavedChanges, saveNow } =
    useBuildProgress(user, target?.clientId ?? null);

  // Open-gate check - only runs once we actually have grid data (detail
  // mode). Routes through utils/familyAwareValidity.ts: if the pattern's
  // main-row colors exactly match the 'diagonal' constructive technique
  // (utils/patternFamilyDetection.ts), this runs computePatternValidityV2Directed
  // (same lattice/solver as the general path, search ordered by the known
  // direction instead of plain palette order - see that function's header
  // for why this is the real diagonal-specific path rather than a
  // relabeled general result, and for real step-count evidence). Otherwise
  // (any 'none' reason), this is byte-for-byte the same as a direct
  // computePatternValidityV2 call - see familyAwareValidity.ts's own header
  // and its test file for the checked (not just claimed) guarantee that the
  // non-diagonal path is unchanged. This IS the live V2 family-aware gate -
  // there is no separate "Design Center Save" validity check anywhere in
  // the app; Design Center (BuildScreen.tsx) only runs validity for its own
  // debounced live-paint highlighting, and that call still uses V1
  // (utils/patternValidity.ts), which is a separate, legitimate use case.
  const familyAware = useMemo(
    () => (detailGrid && detailConfig ? computeFamilyAwareValidity(detailGrid, detailConfig.palette) : null),
    [detailGrid, detailConfig]
  );

  // "Practice Tracing" split view (see chat) - a manual, unassisted twin
  // of this same diagram where every line starts blank and you fill it in
  // yourself, side by side with the real computed answer for comparison.
  // Guesses persist locally per-pattern (utils/storage.ts, same mechanism
  // buildProgress already uses) so leaving and coming back keeps your work.
  const [showTracePuzzle, setShowTracePuzzle] = useState(false);
  const [traceGuesses, setTraceGuesses] = useState<Record<string, string>>({});
  const [traceCopied, setTraceCopied] = useState(false);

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

  // The pattern's own real starting colors (row 1 is always a full main
  // row - see BuildInstructionView's colorTally note for why that's
  // reliable). dualGrid.main is [widthIndex][lengthIndex] (confirmed
  // directly against real data earlier in this conversation - NOT
  // [row][col] in the row-1-first sense), so row 1's colors are
  // main[r][0] for every width index r, not main[0].
  const tracePalette = useMemo(() => {
    if (!detailGrid) return [];
    const widthCount = detailGrid.main.length;
    const rowOne = Array.from({ length: widthCount }, (_, r) => detailGrid.main[r]?.[0] ?? null);
    return Array.from(new Set(rowOne.filter((c): c is string => c != null)));
  }, [detailGrid]);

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

    // Landing on a specific pattern's Build Center page IS what "started"
    // means - mark it here rather than at each individual entry point
    // ("Yes, Build It!", a picker selection), so it's correct no matter how
    // this page was reached. Idempotent server-side (only the first call
    // actually writes anything), so no harm in calling it every time.
    markBuildStarted(user.id, target.clientId);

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
      <ScrollView contentContainerStyle={[s.container, showTracePuzzle && s.containerWide]}>
        <View style={s.topRow}>
          <TouchableOpacity onPress={handleChoosePattern}>
            <Text style={s.backLink}>← Choose a Different Pattern</Text>
          </TouchableOpacity>

          <TouchableOpacity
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
              {detailConfig.cols} x {detailConfig.rows} - {detailConfig.colorCount} colors
            </Text>

            {/* Pattern family classification (utils/familyAwareValidity.ts) -
                always shown, regardless of which family (or none) was
                detected, so this label's presence/absence isn't itself a
                signal of anything - only its text is. */}
            {familyAware && (
              <Text style={s.familyLabel}>
                {familyAware.source === 'diagonal'
                  ? `🧵 Solved via diagonal fast path (direction: ${familyAware.direction}, ${familyAware.searchSteps} steps)`
                  : `Pattern family: none (${familyAware.reason})`}
              </Text>
            )}

            <TouchableOpacity style={s.debugCopyBtn} onPress={handleCopyPatternData}>
              <Text style={s.debugCopyBtnTxt}>
                {patternDataCopied ? 'Copied!' : '📋 Copy dualGrid + palette (debug)'}
              </Text>
            </TouchableOpacity>

            <View style={s.previewWrapper}>
              <PatternThumbnail
                dualGrid={detailGrid}
                fitWidth={DETAIL_PREVIEW_WIDTH}
                dimmedInstructionRows={new Set(buildProgress)}
              />
            </View>

            {familyAware && !familyAware.valid && !showTracePuzzle ? (
              <View style={s.blockedWrapper}>
                {familyAware.renderData.stepLimitReached ? (
                  // Step-cap exhaustion, NOT a proven contradiction (see
                  // utils/patternValidityV2.ts's own PatternValidityResultV2
                  // doc comment: stepLimitReached means "inconclusive," not
                  // "confidently disproven" - contradictions may be empty).
                  // No "Fix in Design Center" button here since nothing was
                  // actually proven wrong to go fix.
                  <>
                    <Text style={s.blockedTitle}>This Pattern Couldn't Be Fully Checked</Text>
                    <Text style={s.blockedText}>
                      This pattern is complex enough that we couldn't finish checking it - it
                      might still be buildable, we just can't confirm it yet. You can practice
                      tracing it by hand below in the meantime.
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={s.blockedTitle}>This Pattern Can't Be Opened Yet</Text>
                    <Text style={s.blockedText}>
                      This pattern can't be opened yet - it has a knotting conflict that needs to be
                      fixed in Design Center first. You can still practice tracing it by hand below,
                      though - that doesn't require it to be fully valid.
                    </Text>
                    <TouchableOpacity
                      style={s.blockedBtn}
                      onPress={() => onOpenInDesignCenter(target.clientId)}
                    >
                      <Text style={s.blockedBtnTxt}>Fix in Design Center</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            ) : !showTracePuzzle ? (
              <BuildInstructionView
                dualGrid={detailGrid}
                palette={detailConfig.palette}
                rowTechniques={rowTechniques}
                buildProgress={buildProgress}
                onMarkRowDone={markRowDone}
                onUndoRowDone={undoRowDone}
                onSetRowTechnique={setRowTechnique}
              />
            ) : null}

            {/* Practice Tracing toggle - deliberately available even when the
                pattern is blocked above (that's the whole point: working
                through a pattern that's currently too hard to build, by
                hand, side by side with the real computed answer). */}
            <TouchableOpacity
              style={s.tracePuzzleToggle}
              onPress={() => setShowTracePuzzle(v => !v)}
            >
              <Text style={s.tracePuzzleToggleTxt}>
                {showTracePuzzle ? '← Hide Practice Tracing' : '✏️ Practice Tracing (Split View)'}
              </Text>
            </TouchableOpacity>

            {showTracePuzzle && (
              <>
                <View style={s.tracePuzzleSharedHeader}>
                  <Text style={s.splitPaneLabel}>
                    {tracePalette.length} starting color{tracePalette.length === 1 ? '' : 's'}:
                  </Text>
                  <View style={s.tracePuzzleSwatchRow}>
                    {tracePalette.map(c => (
                      <View key={c} style={[s.tracePuzzleSwatch, { backgroundColor: c }]} />
                    ))}
                  </View>
                </View>
                <View style={[s.splitView, stackPanels && s.splitViewStacked]}>
                  <View style={s.splitPane}>
                    <Text style={s.splitPaneLabel}>Your guesses (tap a line to color it)</Text>
                    {stackPanels ? (
                      <TraceableInstructionView
                        dualGrid={detailGrid}
                        guesses={traceGuesses}
                        onSetGuess={handleSetTraceGuess}
                        palette={tracePalette}
                        fitWidth={windowWidth - 80}
                      />
                    ) : (
                      <ScrollView horizontal>
                        <TraceableInstructionView
                          dualGrid={detailGrid}
                          guesses={traceGuesses}
                          onSetGuess={handleSetTraceGuess}
                          palette={tracePalette}
                        />
                      </ScrollView>
                    )}
                  </View>
                  {/* The real computed answer is desktop-only - on a phone-
                      width screen, showing two panels (even stacked) meant
                      constant scrolling just to compare them; here, only
                      the editable side is worth showing at all. */}
                  {!stackPanels && (
                    <View style={s.splitPane}>
                      <Text style={s.splitPaneLabel}>The real computed answer</Text>
                      <ScrollView horizontal>
                        <BuildInstructionView
                          dualGrid={detailGrid}
                          palette={detailConfig.palette}
                          rowTechniques={rowTechniques}
                          buildProgress={[]}
                          onMarkRowDone={() => {}}
                          onUndoRowDone={() => {}}
                          hideHeader
                        />
                      </ScrollView>
                    </View>
                  )}
                </View>
              </>
            )}

            {showTracePuzzle && Object.keys(traceGuesses).length > 0 && (
              <View style={s.exportWrapper}>
                <View style={s.exportHeaderRow}>
                  <Text style={s.exportLabel}>
                    Paste this to share what you traced (for review, not needed to keep working)
                  </Text>
                  <TouchableOpacity style={s.copyBtn} onPress={handleCopyTraceGuesses}>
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
    <ScrollView contentContainerStyle={s.container}>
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
            style={s.card}
            onPress={() => onSelectPattern(p.clientId)}
          >
            <View style={s.thumbnailWrapper}>
              <PatternThumbnail
                dualGrid={{ main: p.gridMain, gap: p.gridGap }}
                diamondSize={CARD_DIAMOND_SIZE}
                maxCols={CARD_MAX_COLS}
              />
            </View>
            <View style={s.cardTopRow}>
              <Text style={s.cardName} numberOfLines={1}>{p.name}</Text>
              <Text style={s.cardNumber}>#{formatPatternNumber(p.displayNumber)}</Text>
            </View>
            <Text style={s.cardMetaTxt}>{p.cols} x {p.rows}</Text>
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
