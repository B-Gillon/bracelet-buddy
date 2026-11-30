import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import type { BuildProgress } from '../types/pattern';
import type { Point, StripedDiagram } from '../utils/stripedDiagram';
import { geometry, makeStyles, PHONE_WIDTH, TOP_PAD } from './BuildInstructionViewV2';
import KnotArrow from './KnotArrow';
import KnotLegend from './KnotLegend';
import { tapTarget } from '../utils/tapTarget';

// Build Center's diagram for a pattern with stripe rows. Knot rows look like
// BuildInstructionViewV2's. A stripe row is one numbered row: a bar in the
// leading string's color with arrows showing which way it travels, over the
// strings moving one place the other way. A row's message sits above it and,
// like the row numbers, stays put when the diagram scrolls sideways.

const MESSAGE_SPACE = 52;
const MESSAGE_WIDTH = 220; // room for a message in two lines, however narrow the diagram
// a block arrow pointing right, centered on the origin
const CHEVRON = '15,0 2,-11 2,-5.5 -15,-5.5 -15,5.5 2,5.5 2,11';

export default function StripedInstructionView({
  diagram,
  buildProgress,
  onMarkRowDone,
  onUndoRowDone,
  hideHeader,
}: {
  diagram: StripedDiagram;
  buildProgress: BuildProgress;
  onMarkRowDone: (rowIndex: number) => void;
  onUndoRowDone: (rowIndex: number) => void;
  hideHeader?: boolean; // no tally or legend, beside Practice Tracing
}) {
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const { rows } = diagram;
  const knots = diagram.strings / 2;

  const { width: windowWidth } = useWindowDimensions();
  const isPhone = windowWidth < PHONE_WIDTH;
  const [outerWidth, setOuterWidth] = useState<number | null>(null);
  const available = isPhone ? outerWidth ?? windowWidth - 24 : null;
  const g = useMemo(() => geometry(available, knots), [available, knots]);
  const width = g.sidePad * 2 + knots * g.spacing;

  const done = new Set(buildProgress);
  const maxDone = Math.max(-1, ...rows.map((_, i) => (done.has(i + 1) ? i + 1 : -1)));

  // row tops, leaving room above a row for its message
  const tops: number[] = [];
  let y = TOP_PAD + g.stripHeight;
  for (const row of rows) {
    if (row.kind === 'stripe' && row.message) y += MESSAGE_SPACE;
    tops.push(y);
    y += g.rowHeight;
  }
  const height = y + TOP_PAD;
  // messages are centered on the part of the diagram that is in view
  const inView = available == null ? width : Math.min(width, available - g.marginWidth);
  const messageLeft = g.marginWidth + (inView - MESSAGE_WIDTH) / 2;

  const px = (x: number) => g.sidePad + x * g.spacing;
  const py = (p: Point) =>
    p.row < 0
      ? TOP_PAD + g.stripHeight / 2
      : tops[p.row] + (p.at === 'top' ? 0 : p.at === 'mid' ? g.rowHeight / 2 : g.rowHeight);

  const tally = new Map<string, number>();
  for (const color of diagram.start) tally.set(color, (tally.get(color) ?? 0) + 1);

  const lineWidth = Math.max(1.5, 5 * g.scale);
  const barHeight = Math.min(30, Math.max(18, 30 * g.scale));
  const dot = g.dotSize * (g.scale < 1 ? 1 : 0.8);

  return (
    <View style={s.outer} onLayout={e => setOuterWidth(e.nativeEvent.layout.width)}>
      {!hideHeader && <View style={s.tallyRow}>
        <Text style={s.tallyLabel}>{diagram.strings} strings to start:</Text>
        {[...tally].map(([color, count]) => (
          <View key={color} style={s.tallyChip}>
            <View style={[s.tallyDot, { backgroundColor: color }]} />
            <Text style={s.tallyCount}>x{count}</Text>
          </View>
        ))}
      </View>}
      {!hideHeader && diagram.spare > 0 && (
        <Text style={s.spareLine}>{diagram.spare} of these strings can be any color.</Text>
      )}
      {!hideHeader && rows.some(r => r.kind === 'knots') && <KnotLegend />}
      <View style={[s.container, isPhone && s.containerPhone]}>
        <View style={[s.marginCol, { height, width: g.marginWidth }]}>
          {rows.map((_, i) => {
            const index = i + 1;
            const isDone = done.has(index);
            const canUndo = index === maxDone;
            return (
              <View key={index} style={[s.marginRow, { top: tops[i], height: g.rowHeight }]}>
                <Text style={[s.marginRowTxt, isDone && s.marginRowTxtDone]}>Row {index}</Text>
                <TouchableOpacity {...tapTarget(undefined, undefined, 1.5)}
                  style={[s.doneToggle, isDone && s.doneToggleOn, isDone && !canUndo && s.doneToggleLocked]}
                  disabled={isDone && !canUndo}
                  onPress={() => (isDone ? onUndoRowDone(index) : onMarkRowDone(index))}
                  {...({
                    title: isDone ? (canUndo ? 'Mark row undone' : 'Finish undoing later rows first') : 'Mark row done',
                  } as any)}
                >
                  {isDone && <Text style={s.doneToggleCheck}>✓</Text>}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator style={s.diagramScroll}>
          <View style={{ width, height }}>
            <Svg width={width} height={height} style={{ position: 'absolute' }}>
              {diagram.lines.map((line, n) => {
                const x1 = px(line.from.x);
                const x2 = px(line.to.x);
                const y1 = py(line.from);
                const y2 = py(line.to);
                const mid = (y1 + y2) / 2;
                const faded = done.has(line.from.row + 1) && done.has(line.to.row + 1);
                return (
                  <Path
                    key={n}
                    d={`M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`}
                    stroke={line.color}
                    strokeWidth={lineWidth}
                    fill="none"
                    strokeLinecap="round"
                    opacity={faded ? 0.3 : 1}
                  />
                );
              })}
              {rows.map((row, i) => {
                if (row.kind !== 'stripe') return null;
                const middle = tops[i] + g.rowHeight / 2;
                const across = knots * g.spacing;
                // one arrow where three would overlap
                const places = across < 3 * barHeight * 1.4 ? [0.5] : [0.25, 0.5, 0.75];
                const arrowScale = Math.min(barHeight, across) / 36;
                return (
                  <React.Fragment key={`bar-${i}`}>
                    <Rect
                      x={px(0)}
                      y={middle - barHeight / 2}
                      width={across}
                      height={barHeight}
                      rx={barHeight / 2}
                      fill={row.color}
                      stroke="#ffffff"
                      strokeWidth={2}
                      opacity={done.has(i + 1) ? 0.3 : 1}
                    />
                    {places.map(at => (
                      <Path
                        key={at}
                        d={`M ${CHEVRON.split(' ').join(' L ')} Z`}
                        transform={`translate(${px(0) + across * at}, ${middle}) scale(${row.side === 'left' ? arrowScale : -arrowScale}, ${arrowScale})`}
                        fill="#ffffff"
                        stroke="#000000"
                        strokeWidth={2.5}
                        opacity={done.has(i + 1) ? 0.3 : 1}
                      />
                    ))}
                  </React.Fragment>
                );
              })}
            </Svg>

            {diagram.dots.map((d, n) => (
              <View
                key={n}
                style={[
                  s.boundaryDot,
                  {
                    left: px(d.x) - dot / 2,
                    top: TOP_PAD + g.stripHeight / 2 - dot / 2,
                    width: dot,
                    height: dot,
                    borderRadius: dot / 2,
                    borderWidth: 1,
                    backgroundColor: d.color,
                  },
                ]}
              />
            ))}

            {rows.map((row, i) => {
              if (row.kind !== 'knots') return null;
              const middle = tops[i] + g.rowHeight / 2;
              return row.knots.map(knot => (
                <View
                  key={`${i}-${knot.pos}`}
                  style={[
                    s.knot,
                    {
                      left: px(knot.x) - g.knotSize / 2,
                      top: middle - g.knotSize / 2,
                      width: g.knotSize,
                      height: g.knotSize,
                      borderRadius: g.knotSize / 2,
                      borderWidth: Math.max(1, 3 * g.scale),
                      backgroundColor: knot.color,
                      opacity: done.has(i + 1) ? 0.3 : 1,
                    },
                  ]}
                />
              ));
            })}

            <Svg width={width} height={height} style={{ position: 'absolute', pointerEvents: 'none' }}>
              {rows.map((row, i) =>
                row.kind !== 'knots'
                  ? null
                  : row.knots.map(knot => (
                      <KnotArrow
                        key={`${i}-${knot.pos}`}
                        type={knot.type}
                        x={px(knot.x)}
                        y={tops[i] + g.rowHeight / 2}
                        scale={g.scale}
                        opacity={done.has(i + 1) ? 0.3 : 1}
                      />
                    ))
              )}
            </Svg>

          </View>
        </ScrollView>

        {/* outside the scrolling area, so a message stays in view */}
        {rows.map((row, i) =>
          row.kind === 'stripe' && row.message ? (
            <View
              key={`message-${i}`}
              style={{
                position: 'absolute', left: messageLeft, width: MESSAGE_WIDTH, top: tops[i] - MESSAGE_SPACE,
                height: MESSAGE_SPACE, alignItems: 'center', justifyContent: 'center',
                pointerEvents: 'none',
              }}
            >
              <Text
                style={{
                  fontSize: 12, lineHeight: 16, textAlign: 'center', color: theme.textMuted,
                  backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border,
                  borderRadius: 8, paddingVertical: 4, paddingHorizontal: 8,
                }}
              >
                {row.message}
              </Text>
            </View>
          ) : null
        )}
      </View>
    </View>
  );
}
