import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const DOT = 26;
// Strings run 30 apart, so a touch area can be no wider without overlapping.
const TOUCH_WIDTH = 30;
const TOUCH_HEIGHT = 44;

// The tappable marker on a line in Practice Tracing, centered on (x, y).
export default function TraceDot({
  x, y, color, onPress,
}: {
  x: number;
  y: number;
  color: string | undefined;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Color this line"
      style={{
        position: 'absolute', left: x - TOUCH_WIDTH / 2, top: y - TOUCH_HEIGHT / 2,
        width: TOUCH_WIDTH, height: TOUCH_HEIGHT, alignItems: 'center', justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 2,
          backgroundColor: color ?? theme.surfaceMuted,
          borderColor: color ? '#ffffff' : theme.border,
        }}
      />
    </TouchableOpacity>
  );
}

// The colors a marker steps through: each palette color, then blank again.
export function nextColor(palette: string[], current: string | undefined): string | null {
  if (current == null) return palette[0] ?? null;
  const i = palette.indexOf(current);
  if (i === -1 || i === palette.length - 1) return null;
  return palette[i + 1];
}
