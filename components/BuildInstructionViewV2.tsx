import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, View, Text, StyleSheet, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';
import { Theme } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { DualGrid, RowTechnique, RowTechniques, BuildProgress } from '../types/pattern';
import { buildInstructionRows, buildRawRows, candidatePositions, InstructionKnot } from '../utils/knotInstructions';
import { edgeKey, computeContrastBorderColor } from '../utils/patternValidity';
import { DiagramData, NO_BUILD } from '../utils/solver/diagram';
import { rawRows } from '../utils/solver/lattice';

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
// BOUNDARY STRIP: a thin strip above Row 1 draws the pattern's starting layout
// (the L=0 boundary column) as small dots with lines flowing down into Row 1's
// knots. The dots keep the painted colors. The lines and the "strings to
// start" tally use the start strings of the solver's chosen build (see
// utils/solver/diagram.ts), which may differ from the paint at the ends.
//
// This component draws what it is given in `diagram`; it runs no checker.
//
// PHONES: below PHONE_WIDTH the whole diagram is narrowed to fit the screen
// instead of scrolling sideways. Wider screens are drawn as before.
//
// A gap row's own recurring edge positions (NOT the boundary) are a
// different thing entirely - a derived pass-through, not a certainty (see
// patternValidityV2.ts). Their painted color isn't reliable, so they no
// longer get their own dot at all - the connecting line through that point
// (colored from diagram.edges) is the
// only thing drawn there now.

const ROW_HEIGHT = 100;
const KNOT_SPACING = 60;
const KNOT_SIZE = 52;
const BOUNDARY_DOT_SIZE = 14;
const BOUNDARY_STRIP_HEIGHT = 56;
const MARGIN_WIDTH = 84;
const TOP_PAD = 24;
const SIDE_PAD = 30;
const PHONE_WIDTH = 600;
const PHONE_MARGIN_WIDTH = 80;
const PHONE_MIN_ROW_HEIGHT = 34; // keeps the row label and done toggle apart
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

// All sizes that depend on how much room there is. `scale` is 1 except on a
// phone-width screen with a pattern too wide to fit at full size.
function geometry(available: number | null, knotCount: number) {
  let spacing = KNOT_SPACING;
  if (available != null && knotCount > 0) {
    const room = available - PHONE_MARGIN_WIDTH;
    spacing = Math.min(KNOT_SPACING, room / (knotCount + 1));
    if (spacing < 16) spacing = (room - 16) / knotCount;
    spacing = Math.max(1, spacing);
  }
  const scale = spacing / KNOT_SPACING;
  const sidePad = available == null ? SIDE_PAD : Math.max(8, spacing / 2);
  const rowHeight = available == null ? ROW_HEIGHT : Math.max(PHONE_MIN_ROW_HEIGHT, ROW_HEIGHT * scale);
  const stripHeight = Math.max(24, BOUNDARY_STRIP_HEIGHT * scale);
  return {
    scale,
    spacing,
    sidePad,
    rowHeight,
    stripHeight,
    marginWidth: available == null ? MARGIN_WIDTH : PHONE_MARGIN_WIDTH,
    knotSize: KNOT_SIZE * scale,
    dotSize: Math.max(5, BOUNDARY_DOT_SIZE * scale),
    // Gap rows place knot p at p*spacing; main rows sit inset by half a step
    // (nested between two gap neighbors), matching the diamond lattice.
    knotX: (pass: 'main' | 'gap', displayPos: number) =>
      sidePad + (pass === 'gap' ? displayPos * spacing : displayPos * spacing + spacing / 2),
    // Top edge of row i's band, below the boundary strip - every Y position
    // goes through this so margin, lines, knots and arrows cannot drift apart.
    rowTopY: (i: number) => TOP_PAD + stripHeight + i * rowHeight,
  };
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
  rowTechniques,
  buildProgress,
  onMarkRowDone,
  onUndoRowDone,
  hideHeader,
  diagram = NO_BUILD,
}: {
  dualGrid: DualGrid;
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
  // Line colors, start strings and knots to flash. Without it every line is
  // drawn dashed (no build known).
  diagram?: DiagramData;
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

  const { width: windowWidth } = useWindowDimensions();
  const isPhone = windowWidth < PHONE_WIDTH;
  const [outerWidth, setOuterWidth] = useState<number | null>(null);
  const available = isPhone ? outerWidth ?? windowWidth - 24 : null;
  const g = useMemo(() => geometry(available, maxKnotCount), [available, maxKnotCount]);
  const diagramWidth = g.sidePad * 2 + Math.max(0, maxKnotCount - 1) * g.spacing + g.spacing;
  const totalHeight = TOP_PAD * 2 + g.stripHeight + rows.length * g.rowHeight;

  // How many strings to start with, and how many of each color - the "go cut
  // these" list. With a build these are its actual 2N start strings. With the
  // old checker ('painted') it is Row 1's painted colors, each counted twice,
  // an estimate. Without a build nothing is shown.
  const start = diagram.start;
  const colorTally = useMemo(() => {
    const counts = new Map<string, number>();
    if (start === 'painted') {
      for (const knot of rows[0]?.knots ?? []) {
        if (knot.color != null) counts.set(knot.color, (counts.get(knot.color) ?? 0) + 2);
      }
    } else if (start) {
      for (const color of start.colors) counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    return [...counts].map(([color, count]) => ({ color, count }));
  }, [rows, start]);

  // Knots to flash, with a static non-palette ring (see
  // PATTERN-VALIDITY-PLAN.md section 4).
  const invalidKnotKeys = diagram.invalidKnotKeys;

  const invalidBorderColor = useMemo(
    () =>
      computeContrastBorderColor(
        Array.from(new Set(rawRows(dualGrid).flat().filter((c): c is string => c != null)))
      ),
    [dualGrid]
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

  // Every connecting segment. A real knot always ties exactly 2 strings in and
  // 2 out, so it draws a line to EVERY one of its geometric candidates. Each
  // line's color comes directly from diagram.edges; a line missing from it has
  // no known color and is drawn dashed grey.
  const lines = useMemo(() => {
    const segs: { key: string; d: string; color: string; confirmed: boolean; done: boolean }[] = [];
    for (let i = 0; i < rows.length - 1; i++) {
      const row = rows[i];
      const nextRow = rows[i + 1];
      const y = g.rowTopY(i) + g.rowHeight / 2;
      const nextY = g.rowTopY(i + 1) + g.rowHeight / 2;
      const midY = (y + nextY) / 2;
      for (const knot of row.knots) {
        if (knot.color == null) continue;
        const x = g.knotX(row.pass, knot.displayPos);
        const candidates = candidatePositions(knot.displayPos, row.knots.length, nextRow.knots.length);
        for (const targetPos of candidates) {
          const target = nextRow.knots[targetPos];
          const targetX = g.knotX(nextRow.pass, targetPos);
          const resolvedColor = diagram.edges[edgeKey(i, knot.displayPos, targetPos)];
          segs.push({
            key: `${knot.key}->${target.key}`,
            // A smooth S-curve (vertical in/out, bowing between) rather
            // than a straight diagonal - the "no hard angles" strand look.
            d: `M ${x} ${y} C ${x} ${midY}, ${targetX} ${midY}, ${targetX} ${nextY}`,
            color: resolvedColor ?? UNCONFIRMED_COLOR,
            confirmed: resolvedColor != null,
            done: doneSet.has(row.index) && doneSet.has(nextRow.index),
          });
        }
      }
    }
    return segs;
  }, [rows, doneSet, diagram, g]);

  // The boundary strip's lines, from each starting position down into Row 1:
  // the chosen build's colors, the painted color with the old checker, dashed
  // when there is no build.
  const boundaryLines = useMemo(() => {
    if (!boundaryRow || rows.length === 0) return [];
    const row0 = rows[0];
    const segs: { key: string; d: string; color: string; confirmed: boolean }[] = [];
    const y = TOP_PAD + g.stripHeight / 2;
    const nextY = g.rowTopY(0) + g.rowHeight / 2;
    const midY = (y + nextY) / 2;
    boundaryRow.colors.forEach((painted, p) => {
      if (painted == null) return;
      const x = g.knotX('gap', p);
      const candidates = candidatePositions(p, boundaryRow.colors.length, row0.knots.length);
      for (const targetPos of candidates) {
        const target = row0.knots[targetPos];
        if (!target) continue;
        const targetX = g.knotX('main', targetPos);
        const color = start === 'painted' ? painted : start?.edges[`${p}->${targetPos}`];
        segs.push({
          key: `boundary-${p}->${target.key}`,
          d: `M ${x} ${y} C ${x} ${midY}, ${targetX} ${midY}, ${targetX} ${nextY}`,
          color: color ?? UNCONFIRMED_COLOR,
          confirmed: color != null,
        });
      }
    });
    return segs;
  }, [boundaryRow, rows, start, g]);

  // Arrow triangles for every real knot, drawn in their own SVG layer on
  // top of the knot circles - see the ARROW_POINTS comment above for why
  // this replaced the old text-glyph approach.
  const arrows = useMemo(() => {
    const out: { key: string; x: number; y: number; deg: number; done: boolean }[] = [];
    rows.forEach((row, i) => {
      const isDone = doneSet.has(row.index);
      const y = g.rowTopY(i) + g.rowHeight / 2;
      for (const knot of row.knots as InstructionKnot[]) {
        if (!knot.isKnot) continue;
        const x = g.knotX(row.pass, knot.displayPos);
        out.push({ key: knot.key, x, y, deg: knot.arrow === 'right' ? 45 : 135, done: isDone });
      }
    });
    return out;
  }, [rows, doneSet, g]);

  const lineWidth = Math.max(1.5, 5 * g.scale);
  const dashedWidth = Math.max(1, 3.5 * g.scale);
  const dashes = g.scale === 1 ? '7,6' : `${Math.max(2, 7 * g.scale)},${Math.max(2, 6 * g.scale)}`;

  return (
    <View style={s.outer} onLayout={e => setOuterWidth(e.nativeEvent.layout.width)}>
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
          <Text style={[s.legendTxt, isPhone && s.legendTxtPhone]}>dashed = a second string ties in here too, exact color not shown</Text>
        </View>
      )}

      <View style={s.container}>
        <View style={[s.marginCol, { height: totalHeight, width: g.marginWidth }]}>
          {rows.map((row, i) => {
            const isDone = doneSet.has(row.index);
            const canUndo = row.displayNumber === maxDoneDisplayNumber;
            const y = g.rowTopY(i);
            return (
              <View key={row.index} style={[s.marginRow, { top: y, height: g.rowHeight }]}>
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
              {/* Boundary strip lines drawn first; never faded. */}
              {boundaryLines.map(line => (
                <Path
                  key={line.key}
                  d={line.d}
                  stroke={line.color}
                  strokeWidth={line.confirmed ? lineWidth : dashedWidth}
                  strokeDasharray={line.confirmed ? undefined : dashes}
                  fill="none"
                  strokeLinecap="round"
                />
              ))}
              {/* Confirmed lines next, unconfirmed (dashed) on top so the
                  dashes are not buried under a crossing strand. Confirmed
                  lines are full opacity except when done. */}
              {lines.filter(l => l.confirmed).map(line => (
                <Path
                  key={line.key}
                  d={line.d}
                  stroke={line.color}
                  strokeWidth={lineWidth}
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
                  strokeWidth={dashedWidth}
                  strokeDasharray={dashes}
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
                const x = g.knotX('gap', p);
                const y = TOP_PAD + g.stripHeight / 2;
                return (
                  <View
                    key={`boundary-dot-${p}`}
                    style={[
                      s.boundaryDot,
                      { left: x - g.dotSize / 2, top: y - g.dotSize / 2, backgroundColor: color },
                      g.scale < 1 && { width: g.dotSize, height: g.dotSize, borderRadius: g.dotSize / 2, borderWidth: 1 },
                    ]}
                  />
                );
              })}

            {rows.map((row, i) => {
              const isDone = doneSet.has(row.index);
              const y = g.rowTopY(i) + g.rowHeight / 2;
              return row.knots.map(knot => {
                const x = g.knotX(row.pass, knot.displayPos);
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
                          left: x - g.knotSize / 2,
                          top: y - g.knotSize / 2,
                          backgroundColor: knot.color ?? theme.border,
                          opacity: isDone ? 0.3 : 1,
                        },
                        g.scale < 1 && {
                          width: g.knotSize,
                          height: g.knotSize,
                          borderRadius: g.knotSize / 2,
                          borderWidth: Math.max(1, 3 * g.scale),
                        },
                      ]}
                    />
                    {isInvalid && (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          s.knotInvalidBorder,
                          {
                            left: x - g.knotSize / 2 - 3,
                            top: y - g.knotSize / 2 - 3,
                            width: g.knotSize + 6,
                            height: g.knotSize + 6,
                            borderRadius: (g.knotSize + 6) / 2,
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
                  transform={`translate(${arrow.x}, ${arrow.y}) rotate(${arrow.deg}) scale(${g.scale})`}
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
    legendTxtPhone: { flexShrink: 1 },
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
