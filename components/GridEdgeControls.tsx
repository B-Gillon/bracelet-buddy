import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Theme } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { tapTarget } from '../utils/tapTarget';

// The -/+ pair used identically 4x in BuildScreen (top/bottom rows, left/
// right columns) - only the callbacks, tooltip text, and layout axis differ.
export default function GridEdgeControls({
  onDecrease,
  onIncrease,
  decreaseTitle,
  increaseTitle,
  increaseDisabled,
  axis,
}: {
  onDecrease: () => void;
  onIncrease: () => void;
  decreaseTitle: string;
  increaseTitle: string;
  increaseDisabled?: boolean; // at the size limit
  axis: 'row' | 'column'; // 'row' = horizontal pair (top/bottom edges), 'column' = vertical pair (left/right edges)
}) {
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);

  // 28 px buttons 6 apart: 3 px toward each other, the rest outward
  const reach = (first: boolean) => {
    const along: [number, number] = first ? [13, 3] : [3, 13];
    return axis === 'row' ? tapTarget(along, 8) : tapTarget(8, along);
  };

  return (
    <View style={axis === 'row' ? s.rowControls : s.colControls}>
      <TouchableOpacity {...reach(true)} style={s.edgeBtn} onPress={onDecrease} {...({ title: decreaseTitle } as any)}>
        <Text style={s.edgeBtnTxt}>-</Text>
      </TouchableOpacity>
      <TouchableOpacity
        {...reach(false)}
        style={[s.edgeBtn, increaseDisabled && s.edgeBtnDisabled]}
        onPress={onIncrease}
        disabled={increaseDisabled}
        // the role is what lets a screen reader say it is disabled
        accessibilityRole="button"
        {...({ title: increaseTitle } as any)}
      >
        <Text style={s.edgeBtnTxt}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    rowControls: { flexDirection: 'row', gap: 6, marginVertical: 20 },
    colControls: { flexDirection: 'column', gap: 6, marginHorizontal: 20, flexShrink: 0 },
    edgeBtn: {
      width: 28, height: 28, borderRadius: 6,
      borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceMuted,
      alignItems: 'center', justifyContent: 'center',
    },
    edgeBtnDisabled: { opacity: 0.35 },
    edgeBtnTxt: { fontSize: 14, fontWeight: '700', color: theme.textMuted },
  });
}
