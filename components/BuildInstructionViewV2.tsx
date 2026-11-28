import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';
import { Theme } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { DualGrid, RowTechnique, RowTechniques, BuildProgress } from '../types/pattern';
import { buildInstructionRows, buildRawRows, candidatePositions, InstructionKnot } from '../utils/knotInstructions';
import { edgeKey, computeContrastBorderColor } from '../utils/patternValidity';
import { computePatternValidityV2 } from '../utils/patternValidityV2';

// The Build Center detail page's main instructional view - ONE continuous
// diagram for the whole pattern, matching how a real reference pattern
// diagram works: every knot lives in a single shared coordinate grid, and
// real colored strand lines are drawn between knots. A gap row's two edge
// positions aren't real knots (see knotInstructions.ts) - those render as
// nothing but the connecting line itself (see BOUNDARY STRIP note below for
// why they no longer get a dot). Row numbers + a done/undone toggle live in
// a fixed-width margin column on the left; the diagram itself scrolls
// horizontally on its own when a pattern is wide, while the whole thing
// scrolls vertically as part of the page like any other tall content, and
// is centered as a unit within its container.
//
// BOUNDARY STRIP: a thin strip above Row 1 explicitly draws the pattern's
// true starting layout (the one-time L=0 boundary column - see
// patternValidityV2.ts's file header, point 1) as small dots with lines
// flowing down into Row 1's knots, instead of only ever implying it from
// Row 1's own outbound lines. This is always 100% known ground truth - its
// color comes straight from the painted grid via buildRawRows, never from
// the solver's `edges` map (patternValidityV2.ts's public output can't
// represent an edge touching either boundary column at all - see that
// file's own PatternValidityResultV2.edges comment - so this is the one
// place in this diagram that reads raw grid data directly instead of going
// through validity.edges).
//
// A gap row's own recurring edge positions (NOT the boundary) are a
// different thing entirely - a derived pass-through, not a certainty (see
// patternValidityV2.ts). Their painted color isn't reliable, so they no
// longer get their own dot at all - the connecting line through that point
// (colored from validity.edges, the solver's actual derived answer) is the
// only thing drawn there now.

const ROW_HEIGHT = 100;
const KNOT_SPACING = 60;
const KNOT_SIZE = 52;
const BOUNDARY_DOT_SIZE = 14;
const BOUNDARY_STRIP_HEIGHT = 56;
const MARGIN_WIDTH = 84;
const TOP_PAD = 24;
const SIDE_PAD = 30;
const ARROW_LEN = 30;
const ARROW_HEAD_LEN = 13;
const ARROW_SHAFT_HALF_WIDTH = 5.5;
const ARROW_HEAD_HALF_WIDTH = 11;
// A neutral, unmistakably "not a real color" gray for the unconfirmed
// second strand on a knot - see the `lines` memo below for what this
// represents. Deliberately far from anything a real palette color would
// ever be, so it reads as "unknown" rather than blending in as a muted
// version of some actual strand color.
const UNCONFIRMED_COLOR = '#8a8a94';

// Gap rows place knot p at p*SPACING; main rows sit inset by half a step
// (nested between two gap neighbors), matching the same diamond-lattice
// offset the pattern grid itself already uses.
function knotX(pass: 'main' | 'gap', displayPos: number): number {
  return SIDE_PAD + (pass === 'gap' ? displayPos * KNOT_SPACING : displayPos * KNOT_SPACING + KNOT_SPACING / 2);
}

// Top edge of row i's ROW_HEIGHT-tall band, reserving BOUNDARY_STRIP_HEIGHT
// above Row 1 for the boundary strip - every Y position in this component
// goes through this one function so the offset can't drift out of sync
// between the margin column, the lines, the knots, and the arrows.
function rowTopY(i: number): number {
  return TOP_PAD + BOUNDARY_STRIP_HEIGHT + i * ROW_HEIGHT;
}

// A right-pointing block arrow (rectangular shaft + flared triangular
// head, like a "->" road-sign glyph) centered on the origin - callers
// position it with an SVG transform (translate to the knot's center, then
// rotate), which is what actually guarantees pixel-perfect centering:
// doing it this way instead of a text glyph inside a flexbox sidesteps
// font-metric quirks (glyph side-bearings, ascent/descent asymmetry) that
// made the old Unicode arrow look visually off-center inside its circle.
const ARROW_TIP_X = ARROW_LEN / 2;
const ARROW_TAIL_X = -ARROW_LEN / 2;
const ARROW_HEAD_BASE_X = ARROW_TIP_X - ARROW_HEAD_LEN;
const ARROW_POINTS = [
  `${ARROW_TAIL_X},${-ARROW_SHAFT_HALF_WIDTH}`,
  `${ARROW_HEAD_BASE_X},${-ARROW_SHAFT_HALF_WIDTH}`,
  `${ARROW_HEAD_BASE_X},${-ARROW_HEAD_HALF_WIDTH}`,
  `${ARROW_TIP_X},0`,
  `${ARROW_HEAD_BASE_X},${ARROW_HEAD_HALF_WIDTH}`,
  `${ARROW_HEAD_BASE_X},${ARROW_SHAFT_HALF_WIDTH}`,
  `${ARROW_TAIL_X},${ARROW_SHAFT_HALF_WIDTH}`,
].join(' ');

export default function BuildInstructionView({
  dualGrid,
  palette,
  rowTechniques,
  buildProgress,
  onMarkRowDone,
  onUndoRowDone,
  hideHeader,
}: {
  dualGrid: DualGrid;
  // Authored palette order (PatternConfig.palette) - required by
  // utils/patternValidityV2.ts's canonical, deterministic solving. See the
  // V2 migration note for why this can't be derived locally instead.
  palette: (string | null)[];
  rowTechniques: RowTechniques;
  buildProgress: BuildProgress;
  onMarkRowDone: (rowIndex: number) => void;
  onUndoRowDone: (rowIndex: number) => void;
  // Kept in the prop type (BuildCenterScreen still wires it up and persists
  // it) even though there's no UI control here that calls it - the per-row
  // technique still drives arrow direction, just always via its computed
  // default now that the manual override button is gone.
  onSetRowTechnique?: (rowIndex: number, technique: RowTechnique | null) => void;
  // Suppresses the tally/legend text above the diagram - used when this
  // component sits side-by-side with another diagram that doesn't have
  // that header (the Practice Tracing split view), so both diagrams'
  // Row 1 lines up at the same vertical position instead of one being
  // pushed down by header text the other doesn't have.
  hideHeader?: boolean;
}) {
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);

  const rows = useMemo(
    () => buildInstructionRows(dualGrid, rowTechniques),
    [dualGrid, rowTechniques]
  );

  // The pattern's true one-time starting layout (raw row 0 - see the
  // BOUNDARY STRIP note above). Always a 'gap'-type row, one wider than
  // Row 1 (which is always 'main' - see colorTally's comment below),
  // exactly like any other gap-to-main transition in the diagram.
  const boundaryRow = useMemo(() => buildRawRows(dualGrid)[0] ?? null, [dualGrid]);

  // Real, provable hidden colors (utils/patternValidityV2.ts - see
  // PATTERN-VALIDITY-PLAN.md and that file's own header for the algorithm).
  // Used below to upgrade a line from the dashed "unconfirmed" fallback to
  // its actual solid color wherever that's now provable, without ever
  // asserting a color that isn't backed by a hard fact.
  const validity = useMemo(() => computePatternValidityV2(dualGrid, palette), [dualGrid, palette]);

  const doneSet = useMemo(() => new Set(buildProgress), [buildProgress]);

  // A row can only be un-marked if it's the LATEST done row - otherwise
  // you could undo row 3 while row 8 is still marked done, which doesn't
  // make sense for a build sequence you work through in order.
  const maxDoneDisplayNumber = useMemo(() => {
    let max = -1;
    for (const row of rows) if (doneSet.has(row.index)) max = Math.max(max, row.displayNumber);
    return max;
  }, [rows, doneSet]);

  const maxKnotCount = rows.reduce((m, r) => Math.max(m, r.knots.length), 0);
  const diagramWidth = SIDE_PAD * 2 + Math.max(0, maxKnotCount - 1) * KNOT_SPACING + KNOT_SPACING;
  const totalHeight = TOP_PAD * 2 + BOUNDARY_STRIP_HEIGHT + rows.length * ROW_HEIGHT;

  // How many strings to start with, and how many of each color - the
  // "go cut these" shopping list. This is the one piece of the starting
  // layout that's reliably knowable without solving a full per-knot
  // conservation problem (see the WHY THERE'S NO "SECOND STRING PER KNOT"
  // note in knotInstructions.ts): row 1 is always a full/main row, so
  // every one of its knots ties exactly 2 strings - the total is just
  // that row's own displayed colors, each counted twice. This does NOT
  // claim those 2 strings are both that exact color (they often aren't -
  // a knot can tie one string of its own color and one of a different
  // color) - it's an aggregate estimate for a shopping list, not a
  // per-knot diagram claim, which is exactly the distinction that matters
  // here: a wrong-looking specific pair drawn on screen is a real bug, a
  // rounded-up total is just a useful approximation.
  const colorTally = useMemo(() => {
    if (rows.length === 0) return [];
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const knot of rows[0].knots) {
      if (knot.color == null) continue;
      if (!counts.has(knot.color)) order.push(knot.color);
      counts.set(knot.color, (counts.get(knot.color) ?? 0) + 2);
    }
    return order.map(color => ({ color, count: counts.get(color)! }));
  }, [rows]);

  // Every knot involved in a real, provable contradiction (see
  // patternValidityV2.ts) - same "flash + non-palette border, together"
  // rule used on the paint canvas (PATTERN-VALIDITY-PLAN.md section 4),
  // just adapted to this diagram's knot circles instead of diamonds.
  const invalidKnotKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const c of validity.contradictions) {
      keys.add(`${c.row}:${c.position}`);
      if (c.neighborRow != null && c.neighborPosition != null) {
        keys.add(`${c.neighborRow}:${c.neighborPosition}`);
      }
    }
    return keys;
  }, [validity]);

  const invalidBorderColor = useMemo(
    () => computeContrastBorderColor(colorTally.map(c => c.color)),
    [colorTally]
  );

  // Same shared-animated-value approach as PatternGridView, so every
  // flagged knot pulses in lockstep rather than out of phase with itself.
  const flashAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (invalidKnotKeys.size === 0) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flashAnim, { toValue: 1, duration: 650, useNativeDriver: false }),
        Animated.timing(flashAnim, { toValue: 0, duration: 650, useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [invalidKnotKeys, flashAnim]);
  const flashOpacity = flashAnim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] });

  const totalStartingStrings = useMemo(
    () => colorTally.reduce((sum, c) => sum + c.count, 0),
    [colorTally]
  );

  // Every connecting segment. A real knot always ties exactly 2 strings
  // in and 2 out, so it always draws a line to EVERY one of its geometric
  // candidates (see candidatePositions) - never fewer. The color for each
  // specific line comes DIRECTLY from validity.edges (patternValidityV2.ts's
  // authoritative per-line answer) rather than being re-derived here -
  // re-deriving it locally used to disagree with what that file actually
  // proved, which is exactly why lines stayed dashed even after every knot
  // was fully resolved. A line missing from validity.edges is genuinely
  // unresolved (shouldn't happen once the pattern is fully valid) and falls
  // back to the honest "unconfirmed" dashed rendering.
  const lines = useMemo(() => {
    const segs: { key: string; d: string; color: string; confirmed: boolean; done: boolean }[] = [];
    for (let i = 0; i < rows.length - 1; i++) {
      const row = rows[i];
      const nextRow = rows[i + 1];
      const y = rowTopY(i) + ROW_HEIGHT / 2;
      const nextY = rowTopY(i + 1) + ROW_HEIGHT / 2;
      const midY = (y + nextY) / 2;
      for (const knot of row.knots) {
        if (knot.color == null) continue;
        const x = knotX(row.pass, knot.displayPos);
        const candidates = candidatePositions(knot.displayPos, row.knots.length, nextRow.knots.length);
        for (const targetPos of candidates) {
          const target = nextRow.knots[targetPos];
          const targetX = knotX(nextRow.pass, targetPos);
          const key = edgeKey(i, knot.displayPos, targetPos);
          const resolvedColor = validity.edges[key];
          const color = resolvedColor ?? UNCONFIRMED_COLOR;
          const confirmed = resolvedColor != null;
          segs.push({
            key: `${knot.key}->${target.key}`,
            // A smooth S-curve (vertical in/out, bowing between) rather
            // than a straight diagonal - the "no hard angles" strand look.
            d: `M ${x} ${y} C ${x} ${midY}, ${targetX} ${midY}, ${targetX} ${nextY}`,
            color,
            confirmed,
            done: doneSet.has(row.index) && doneSet.has(nextRow.index),
          });
        }
      }
    }
    return segs;
  }, [rows, doneSet, validity]);

  // The boundary strip's own lines, from each starting position down into
  // Row 1 - see the BOUNDARY STRIP note above for why these are colored
  // straight from boundaryRow.colors instead of validity.edges: a boundary
  // position is ground truth by definition, so every edge leaving it
  // carries its own painted color, always, with no solving required (and
  // patternValidityV2.ts's public `edges` map can't represent these edges
  // at all - see that file's own comment on the field).
  const boundaryLines = useMemo(() => {
    if (!boundaryRow || rows.length === 0) return [];
    const row0 = rows[0];
    const segs: { key: string; d: string; color: string }[] = [];
    const y = TOP_PAD + BOUNDARY_STRIP_HEIGHT / 2;
    const nextY = rowTopY(0) + ROW_HEIGHT / 2;
    const midY = (y + nextY) / 2;
    boundaryRow.colors.forEach((color, p) => {
      if (color == null) return;
      const x = knotX('gap', p);
      const candidates = candidatePositions(p, boundaryRow.colors.length, row0.knots.length);
      for (const targetPos of candidates) {
        const target = row0.knots[targetPos];
        if (!target) continue;
        const targetX = knotX('main', targetPos);
        segs.push({
          key: `boundary-${p}->${target.key}`,
          d: `M ${x} ${y} C ${x} ${midY}, ${targetX} ${midY}, ${targetX} ${nextY}`,
          color,
        });
      }
    });
    return segs;
  }, [boundaryRow, rows]);

  // Arrow triangles for every real knot, drawn in their own SVG layer on
  // top of the knot circles - see the ARROW_POINTS comment above for why
  // this replaced the old text-glyph approach.
  const arrows = useMemo(() => {
    const out: { key: string; x: number; y: number; deg: number; done: boolean }[] = [];
    rows.forEach((row, i) => {
      const isDone = doneSet.has(row.index);
      const y = rowTopY(i) + ROW_HEIGHT / 2;
      for (const knot of row.knots as InstructionKnot[]) {
        if (!knot.isKnot) continue;
        const x = knotX(row.pass, knot.displayPos);
        out.push({ key: knot.key, x, y, deg: knot.arrow === 'right' ? 45 : 135, done: isDone });
      }
    });
    return out;
  }, [rows, doneSet]);

  return (
    <View style={s.outer}>
      {!hideHeader && colorTally.length > 0 && (
        <View style={s.tallyRow}>
          <Text style={s.tallyLabel}>{totalStartingStrings} strings to start:</Text>
          {colorTally.map(({ color, count }) => (
            <View key={color} style={s.tallyChip}>
              <View style={[s.tallyDot, { backgroundColor: color }]} />
              <Text style={s.tallyCount}>x{count}</Text>
            </View>
          ))}
        </View>
      )}
      {!hideHeader && (
        <View style={s.legendRow}>
          <View style={s.legendDash} />
          <Text style={s.legendTxt}>dashed = a second string ties in here too, exact color not shown</Text>
        </View>
      )}

      <View style={s.container}>
        <View style={[s.marginCol, { height: totalHeight }]}>
          {rows.map((row, i) => {
            const isDone = doneSet.has(row.index);
            const canUndo = row.displayNumber === maxDoneDisplayNumber;
            const y = rowTopY(i);
            return (
              <View key={row.index} style={[s.marginRow, { top: y, height: ROW_HEIGHT }]}>
                <Text style={[s.marginRowTxt, isDone && s.marginRowTxtDone]}>Row {row.displayNumber}</Text>
                <TouchableOpacity
                  style={[s.doneToggle, isDone && s.doneToggleOn, isDone && !canUndo && s.doneToggleLocked]}
                  disabled={isDone && !canUndo}
                  onPress={() => (isDone ? onUndoRowDone(row.index) : onMarkRowDone(row.index))}
                  {...({
                    title: isDone
                      ? canUndo
                        ? 'Mark row undone'
                        : "Finish undoing later rows first"
                      : 'Mark row done',
                  } as any)}
                >
                  {isDone && <Text style={s.doneToggleCheck}>✓</Text>}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator style={s.diagramScroll}>
          <View style={{ width: diagramWidth, height: totalHeight }}>
            <Svg width={diagramWidth} height={totalHeight} style={StyleSheet.absoluteFill}>
              {/* Boundary strip lines drawn first, always solid/full-color -
                  ground truth, never dashed or faded. */}
              {boundaryLines.map(line => (
                <Path key={line.key} d={line.d} stroke={line.color} strokeWidth={5} fill="none" strokeLinecap="round" />
              ))}
              {/* Confirmed lines next, unconfirmed (dashed) on top - keeps
                  the dashes visible instead of getting buried under a solid
                  strand that happens to cross the same path. Every resolved
                  line renders at full opacity now - patternValidityV2.ts's
                  search finds THE answer, not merely one of several equally
                  valid picks, so there's no "less certain than it looks"
                  case left to fade for (only "done, so dimmed" still
                  applies). */}
              {lines.filter(l => l.confirmed).map(line => (
                <Path
                  key={line.key}
                  d={line.d}
                  stroke={line.color}
                  strokeWidth={5}
                  fill="none"
                  strokeLinecap="round"
                  opacity={line.done ? 0.3 : 1}
                />
              ))}
              {lines.filter(l => !l.confirmed).map(line => (
                <Path
                  key={line.key}
                  d={line.d}
                  stroke={line.color}
                  strokeWidth={3.5}
                  strokeDasharray="7,6"
                  fill="none"
                  strokeLinecap="round"
                  opacity={line.done ? 0.25 : 0.8}
                />
              ))}
            </Svg>

            {/* Boundary strip dots - small and neutral, same visual weight
                as a pass-through point (see file header): this is where
                strings start, not a tie, so it deliberately doesn't look
                like a knot. */}
            {boundaryRow &&
              boundaryRow.colors.map((color, p) => {
                if (color == null) return null;
                const x = knotX('gap', p);
                const y = TOP_PAD + BOUNDARY_STRIP_HEIGHT / 2;
                return (
                  <View
                    key={`boundary-dot-${p}`}
                    style={[
                      s.boundaryDot,
                      { left: x - BOUNDARY_DOT_SIZE / 2, top: y - BOUNDARY_DOT_SIZE / 2, backgroundColor: color },
                    ]}
                  />
                );
              })}

            {rows.map((row, i) => {
              const isDone = doneSet.has(row.index);
              const y = rowTopY(i) + ROW_HEIGHT / 2;
              return row.knots.map(knot => {
                const x = knotX(row.pass, knot.displayPos);
                if (!knot.isKnot) {
                  // A gap row's own recurring edge position - a derived
                  // pass-through, not a certainty (see patternValidityV2.ts
                  // and this file's header). No dot here at all now: its
                  // painted color isn't reliable, and the connecting line
                  // through this exact point already carries the solver's
                  // actual derived color, so a dot here could only ever be
                  // wrong or redundant.
                  return null;
                }
                const isInvalid = knot.isKnot && invalidKnotKeys.has(`${i}:${knot.displayPos}`);
                return (
                  <React.Fragment key={knot.key}>
                    <View
                      style={[
                        s.knot,
                        {
                          left: x - KNOT_SIZE / 2,
                          top: y - KNOT_SIZE / 2,
                          backgroundColor: knot.color ?? theme.border,
                          opacity: isDone ? 0.3 : 1,
                        },
                      ]}
                    />
                    {isInvalid && (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          s.knotInvalidBorder,
                          {
                            left: x - KNOT_SIZE / 2 - 3,
                            top: y - KNOT_SIZE / 2 - 3,
                            borderColor: invalidBorderColor,
                            opacity: flashOpacity,
                          },
                        ]}
                      />
                    )}
                  </React.Fragment>
                );
              });
            })}

            {/* Arrow layer, on top of the knot circles - see the `arrows`
                memo above. Each triangle is drawn pointing right at the
                origin, then translated to its knot's exact center and
                rotated - translate+rotate is what makes the centering
                exact regardless of triangle size. */}
            <Svg width={diagramWidth} height={totalHeight} style={StyleSheet.absoluteFill}>
              {arrows.map(arrow => (
                <Polygon
                  key={arrow.key}
                  points={ARROW_POINTS}
                  transform={`translate(${arrow.x}, ${arrow.y}) rotate(${arrow.deg})`}
                  fill="#ffffff"
                  stroke="#000000"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  opacity={arrow.done ? 0.3 : 1}
                />
              ))}
            </Svg>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    outer: { width: '100%', alignItems: 'center' },
    container: { flexDirection: 'row' },

    tallyRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      marginBottom: 20,
      paddingHorizontal: 16,
    },
    tallyLabel: { fontSize: 13, fontWeight: '700', color: theme.text },
    tallyChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    tallyDot: {
      width: 15,
      height: 15,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: '#ffffff',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.45,
      shadowRadius: 2,
      elevation: 3,
    },
    tallyCount: { fontSize: 13, fontWeight: '600', color: theme.textMuted },

    legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 16 },
    legendDash: {
      width: 22,
      height: 0,
      borderTopWidth: 2,
      borderStyle: 'dashed',
      borderColor: '#8a8a94',
    },
    legendTxt: { fontSize: 11, color: theme.textFaint, fontStyle: 'italic' },

    marginCol: { width: MARGIN_WIDTH, position: 'relative' },
    marginRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
    marginRowTxt: { fontSize: 13, fontWeight: '700', color: theme.textMuted },
    marginRowTxtDone: { color: theme.success },
    doneToggle: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceMuted,
    },
    doneToggleOn: { borderColor: theme.success, backgroundColor: theme.success },
    doneToggleLocked: { opacity: 0.6 },
    doneToggleCheck: { fontSize: 13, fontWeight: '700', color: '#fff' },

    diagramScroll: { flexGrow: 0 },

    // A fixed white ring + dark halo shadow, rather than a theme- or
    // swatch-derived border - the same fix used for swatch selection
    // rings elsewhere in the app (see ColorsCard.tsx): a border color
    // computed from the theme or the swatch's own color can end up
    // matching a dark swatch almost exactly (a near-black knot against
    // this dark-mode background was essentially invisible before this),
    // and a fixed white ring reads clearly against any fill color.
    knot: {
      position: 'absolute',
      width: KNOT_SIZE,
      height: KNOT_SIZE,
      borderRadius: KNOT_SIZE / 2,
      borderWidth: 3,
      borderColor: '#ffffff',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.5,
      shadowRadius: 3,
      elevation: 4,
    },
    knotInvalidBorder: {
      position: 'absolute',
      width: KNOT_SIZE + 6,
      height: KNOT_SIZE + 6,
      borderRadius: (KNOT_SIZE + 6) / 2,
      borderWidth: 3,
    },
    boundaryDot: {
      position: 'absolute',
      width: BOUNDARY_DOT_SIZE,
      height: BOUNDARY_DOT_SIZE,
      borderRadius: BOUNDARY_DOT_SIZE / 2,
      borderWidth: 2,
      borderColor: '#ffffff',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.4,
      shadowRadius: 2,
      elevation: 2,
    },
  });
}
