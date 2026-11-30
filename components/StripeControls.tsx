import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Theme } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { tapTarget } from '../utils/tapTarget';

export type StripeMode = 'add' | 'remove' | null;

// Add stripe / Remove stripe, next to the editor grid.
export default function StripeControls({
  mode, onModeChange, scrolls, markersBelow,
}: {
  mode: StripeMode;
  onModeChange: (mode: StripeMode) => void;
  scrolls: boolean; // the grid is wider than its window
  markersBelow: boolean; // the row of markers under the grid already spaces this
}) {
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const button = (value: 'add' | 'remove', label: string) => (
    <TouchableOpacity
      // not up into the touch areas of the markers when they are just above
      {...tapTarget(4, [markersBelow ? 0 : 5, markersBelow ? 10 : 5])}
      style={[s.btn, mode === value && s.btnOn]}
      onPress={() => onModeChange(mode === value ? null : value)}
      accessibilityRole="button"
      aria-pressed={mode === value}
    >
      <Text style={[s.btnTxt, mode === value && s.btnTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={[s.wrapper, markersBelow && s.wrapperClose]}>
      <View style={s.row}>
        {button('add', 'Add stripe')}
        {button('remove', 'Remove stripe')}
      </View>
      {mode && (
        <Text style={s.hint}>
          {mode === 'add' ? 'Tap a + to add a stripe in the current color.' : 'Tap a stripe to remove it.'}
        </Text>
      )}
      {mode && scrolls && <Text style={s.hint}>↔ Scroll the grid sideways to see more.</Text>}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    wrapper: { alignItems: 'center', gap: 6, marginTop: 10, paddingHorizontal: 12 },
    wrapperClose: { marginTop: 0 },
    row: { flexDirection: 'row', gap: 8 },
    btn: { borderWidth: 1, borderColor: theme.border, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: theme.surfaceMuted },
    btnOn: { borderColor: theme.purple },
    btnTxt: { fontSize: 13, fontWeight: '600', color: theme.textMuted },
    btnTxtOn: { color: theme.purple },
    hint: { fontSize: 12, color: theme.textFaint, fontStyle: 'italic', textAlign: 'center' },
  });
}
