import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import type { DualGrid } from '../types/pattern';
import type { Side } from '../utils/solver/types';
import type { Point, StripedDiagram } from '../utils/stripedDiagram';
import { slotKey, slotX, stripedTrace, stripeMove } from '../utils/stripedTrace';
import { PHONE_WIDTH } from './BuildInstructionViewV2';
import KnotArrow from './KnotArrow';
import TraceDot, { nextColor } from './TraceDot';

// Practice Tracing for a pattern with stripe rows: lines start blank, and on a
// stripe row you tap the end you think leads. Full size, scrolling sideways,
// with the row numbers staying put.

const SPACING = 60;
const SIDE_PAD = 30;
const ROW_HEIGHT = 100;
const STRIP_HEIGHT = 56;
const TOP_PAD = 24;
const KNOT_SIZE = 52;
const BAR_HEIGHT = 30;
const END_SIZE = 32;
const UNGUESSED = '#8a8a94';
// a block arrow pointing right, centered on the origin
const CHEVRON = 'M 15 0 L 2 -11 L 2 -5.5 L -15 -5.5 L -15 5.5 L 2 5.5 L 2 11 Z';

export const leadKey = (row: number) => `lead:${row}`;

export default function StripedTraceView({
  grid, guesses, onSetGuess, palette, reveal,
}: {
  grid: DualGrid;
  guesses: Record<string, string>;
  onSetGuess: (key: string, value: string | null) => void;
  palette: string[];
  // the solved build, to show its arrows; null keeps them hidden
  reveal: StripedDiagram | null;
}) {
  const { theme } = useTheme();
  const trace = useMemo(() => stripedTrace(grid), [grid]);
  const { width: windowWidth } = useWindowDimensions();
  const margin = windowWidth < PHONE_WIDTH ? 56 : 84;
  if (!trace) return null;

  const { rows, strings } = trace;
  const across = (strings / 2) * SPACING;
  const width = SIDE_PAD * 2 + across;
  const first = TOP_PAD + (rows[0]?.kind === 'stripe' ? STRIP_HEIGHT : 0);
  const height = first + rows.length * ROW_HEIGHT + TOP_PAD;
  const top = (row: number) => first + row * ROW_HEIGHT;
  const px = (x: number) => SIDE_PAD + x * SPACING;
  const py = (p: Point) =>
    p.row < 0
      ? TOP_PAD + STRIP_HEIGHT / 2
      : top(p.row) + (p.at === 'top' ? 0 : p.at === 'mid' ? ROW_HEIGHT / 2 : ROW_HEIGHT);

  const curve = (x1: number, y1: number, x2: number, y2: number) =>
    `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
  const line = (key: string, d: string, guess: string | undefined) => (
    <Path
      key={key}
      d={d}
      stroke={guess ?? UNGUESSED}
      strokeWidth={guess ? 5 : 3}
      strokeDasharray={guess ? undefined : '7,6'}
      fill="none"
      strokeLinecap="round"
    />
  );
  // the side drawn for a stripe row: the build's when shown, otherwise yours
  const sideOf = (row: number): Side | undefined => {
    const solved = reveal?.rows[row];
    if (solved?.kind === 'stripe') return solved.side;
    return guesses[leadKey(row)] as Side | undefined;
  };

  return (
    <View style={s.container}>
      <View style={[s.margin, { width: margin, height }]}>
        {rows.map((_, i) => (
          <View key={i} style={[s.marginRow, { top: top(i), height: ROW_HEIGHT }]}>
            <Text style={[s.marginTxt, { color: theme.textMuted }]}>Row {i + 1}</Text>
          </View>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator style={s.scroll}>
        <View style={{ width, height }}>
          <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            {trace.segments.map((seg, n) =>
              line(`seg-${n}`, curve(px(seg.from.x), py(seg.from), px(seg.to.x), py(seg.to)), guesses[seg.key]))}
            {rows.map((row, i) => {
              if (row.kind !== 'stripe') return null;
              const side = sideOf(i);
              const from = top(i);
              const to = from + ROW_HEIGHT;
              const moves = Array.from({ length: strings }, (_, k) => {
                const end = side ? stripeMove(strings, side, k) : k;
                return line(`in-${i}-${k}`, curve(px(slotX(k)), from, px(slotX(end)), to), guesses[slotKey(i, k)]);
              });
              // before a side is picked, either end could cross
              const ends = side
                ? []
                : [[0, strings - 1], [strings - 1, 0]].map(([a, b]) =>
                    line(`either-${i}-${a}`, curve(px(slotX(a)), from, px(slotX(b)), to), undefined));
              const middle = from + ROW_HEIGHT / 2;
              const scale = Math.min(BAR_HEIGHT, across) / 36;
              return (
                <React.Fragment key={`stripe-${i}`}>
                  {moves}
                  {ends}
                  <Rect
                    x={px(0)} y={middle - BAR_HEIGHT / 2} width={across} height={BAR_HEIGHT}
                    rx={BAR_HEIGHT / 2} fill={row.color} stroke="#ffffff" strokeWidth={2}
                  />
                  {side && (across < 3 * BAR_HEIGHT * 1.4 ? [0.5] : [0.25, 0.5, 0.75]).map(place => (
                    <Path
                      key={place}
                      d={CHEVRON}
                      transform={`translate(${px(0) + across * place}, ${middle}) scale(${side === 'left' ? scale : -scale}, ${scale})`}
                      fill="#ffffff" stroke="#000000" strokeWidth={2.5}
                    />
                  ))}
                </React.Fragment>
              );
            })}
          </Svg>

          {trace.markers.map(marker => (
            <TraceDot
              key={marker.key}
              x={px(marker.at.x)}
              y={py(marker.at)}
              color={guesses[marker.key]}
              onPress={() => onSetGuess(marker.key, nextColor(palette, guesses[marker.key]))}
            />
          ))}

          {rows.map((row, i) => {
            const middle = top(i) + ROW_HEIGHT / 2;
            if (row.kind === 'knots') {
              return row.knots.map(knot => (
                <View
                  key={`${i}-${knot.pos}`}
                  style={[
                    s.knot,
                    { pointerEvents: 'none', left: px(knot.x) - KNOT_SIZE / 2, top: middle - KNOT_SIZE / 2, backgroundColor: knot.color },
                  ]}
                />
              ));
            }
            const picked = guesses[leadKey(i)];
            return (['left', 'right'] as const).map(end => (
              <TouchableOpacity
                key={`${i}-${end}`}
                accessibilityRole="button"
                accessibilityLabel={`Row ${i + 1} starts on the ${end}`}
                aria-pressed={picked === end}
                onPress={() => onSetGuess(leadKey(i), picked === end ? null : end)}
                style={[s.endTouch, { left: px(end === 'left' ? 0 : strings / 2) - 22, top: middle - 22 }]}
              >
                {!sideOf(i) && (
                  <View style={[s.end, { backgroundColor: theme.surface, borderColor: theme.purple }]}>
                    <Text style={[s.endTxt, { color: theme.purple }]}>?</Text>
                  </View>
                )}
              </TouchableOpacity>
            ));
          })}

          {reveal && (
            <Svg width={width} height={height} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
              {reveal.rows.map((row, i) =>
                row.kind === 'knots'
                  ? row.knots.map(knot => (
                      <KnotArrow key={`${i}-${knot.pos}`} type={knot.type} x={px(knot.x)} y={top(i) + ROW_HEIGHT / 2} />
                    ))
                  : null)}
            </Svg>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flexDirection: 'row', maxWidth: '100%' },
  margin: { position: 'relative', flexShrink: 0 },
  marginRow: { position: 'absolute', left: 0, right: 0, justifyContent: 'center' },
  marginTxt: { fontSize: 13, fontWeight: '700' },
  scroll: { flexGrow: 0, flexShrink: 1, minWidth: 0 },
  knot: {
    position: 'absolute', width: KNOT_SIZE, height: KNOT_SIZE, borderRadius: KNOT_SIZE / 2,
    borderWidth: 3, borderColor: '#ffffff', shadowColor: '#000000',
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 3, elevation: 4,
  },
  endTouch: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  end: { width: END_SIZE, height: END_SIZE, borderRadius: END_SIZE / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  endTxt: { fontSize: 15, fontWeight: '700' },
});
