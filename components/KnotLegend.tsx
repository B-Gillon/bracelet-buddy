import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Theme } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { KNOT_TYPES, type KnotType } from '../utils/solver/knots';
import KnotArrow from './KnotArrow';
import { tapTarget } from '../utils/tapTarget';

const NAMES: Record<KnotType, string> = {
  forward: 'Forward',
  backward: 'Backward',
  'forward-backward': 'Forward-backward',
  'backward-forward': 'Backward-forward',
};

// The four knot symbols, shown on request.
export default function KnotLegend() {
  const { theme } = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [open, setOpen] = useState(false);
  return (
    <View style={s.wrapper}>
      <TouchableOpacity {...tapTarget(undefined, [8, 20], 0)} onPress={() => setOpen(v => !v)} accessibilityRole="button" aria-expanded={open}>
        <Text style={s.toggle}>Knot symbols {open ? '▾' : '▸'}</Text>
      </TouchableOpacity>
      {open && (
        <View style={s.list}>
          {KNOT_TYPES.map(type => (
            <View key={type} style={s.item}>
              <Svg width={34} height={34} viewBox="-26 -26 52 52">
                <Circle cx={0} cy={0} r={25} fill="#8a8a94" />
                <KnotArrow type={type} x={0} y={0} />
              </Svg>
              <Text style={s.name}>{NAMES[type]}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    // above what follows it, which the toggle's touch area reaches into
    wrapper: { alignItems: 'center', gap: 8, marginBottom: 12, zIndex: 1 },
    toggle: { fontSize: 13, fontWeight: '600', color: theme.purple },
    list: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, paddingHorizontal: 12 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 6, width: 140 },
    name: { fontSize: 12, color: theme.textMuted },
  });
}
