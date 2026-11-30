import React from 'react';
import { G, Path, Polygon } from 'react-native-svg';
import type { KnotType } from '../utils/solver/knots';

// The arrow on a knot, drawn in a knot 52 units across and centered on (0, 0).
// Straight: the knotting string crosses over. Bent: it goes back to its own
// side. All shapes are white with a black outline, so they read on any color.
const STRAIGHT = '15,0 2,-11 2,-5.5 -15,-5.5 -15,5.5 2,5.5 2,11';
// forward-backward: out to the right and back down to the left
const BENT_SHAFT = 'M -8 -14 L 8 -1 L -3 8';
const BENT_HEAD = '-12,15 -7.5,1 3,13.5';

export default function KnotArrow({
  type, x, y, scale = 1, opacity = 1,
}: {
  type: KnotType;
  x: number;
  y: number;
  scale?: number;
  opacity?: number;
}) {
  const bent = type === 'forward-backward' || type === 'backward-forward';
  const turn = bent
    ? type === 'backward-forward' ? ' scale(-1, 1)' : ''
    : ` rotate(${type === 'forward' ? 45 : 135})`;
  return (
    <G transform={`translate(${x}, ${y})${turn} scale(${scale})`} opacity={opacity}>
      {bent ? (
        <>
          <Path d={BENT_SHAFT} stroke="#000000" strokeWidth={9.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          <Polygon points={BENT_HEAD} fill="#000000" stroke="#000000" strokeWidth={4} strokeLinejoin="round" />
          <Path d={BENT_SHAFT} stroke="#ffffff" strokeWidth={5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          <Polygon points={BENT_HEAD} fill="#ffffff" />
        </>
      ) : (
        <Polygon points={STRAIGHT} fill="#ffffff" stroke="#000000" strokeWidth={2.5} strokeLinejoin="round" />
      )}
    </G>
  );
}
