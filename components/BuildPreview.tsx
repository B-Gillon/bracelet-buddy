// "View as Build Diagram" in Design Center: Build Center's diagram, for the
// grid as it is now.
import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useProfile } from '../context/ProfileContext';
import type { DualGrid } from '../types/pattern';
import { useSolvedBuild } from '../hooks/useSolvedBuild';
import { NO_BUILD, toDiagramData } from '../utils/solver/diagram';
import { stripedDiagram } from '../utils/stripedDiagram';
import { hasStripes, unpaintedCount } from '../utils/stripeSections';
import BuildInstructionView from './BuildInstructionViewV2';
import StripedInstructionView from './StripedInstructionView';

export default function BuildPreview({ dualGrid, palette }: { dualGrid: DualGrid; palette: (string | null)[] }) {
  const { theme } = useTheme();
  const { profile } = useProfile();
  const striped = hasStripes(dualGrid);
  const finished = unpaintedCount(dualGrid) === 0;
  const result = useSolvedBuild(finished ? dualGrid : null, palette, profile?.preferred_start_side ?? 'left');
  const diagram = useMemo(
    () => (result && !striped ? toDiagramData(dualGrid, result) : NO_BUILD),
    [dualGrid, result, striped]
  );
  const stripedRows = useMemo(
    () => (result && striped ? stripedDiagram(dualGrid, result) : null),
    [dualGrid, result, striped]
  );

  const note = !finished
    ? 'Finish painting to see the knots.'
    : !result
      ? 'Loading your pattern...'
      : result.verdict === 'invalid'
        ? "We couldn't find a way to tie this pattern."
        : result.verdict === 'unresolved'
          ? "We can't say whether this pattern can be tied."
          : null;

  return (
    <View style={{ width: '100%', alignItems: 'center', paddingVertical: 12 }}>
      {note && (
        <Text style={{ fontSize: 13, color: theme.textSubtle, textAlign: 'center', marginBottom: 12, paddingHorizontal: 16 }}>
          {note}
        </Text>
      )}
      {!striped ? (
        <BuildInstructionView
          dualGrid={dualGrid}
          palette={palette}
          diagram={diagram}
          rowTechniques={[]}
          buildProgress={[]}
          onMarkRowDone={() => {}}
          onUndoRowDone={() => {}}
        />
      ) : stripedRows ? (
        <StripedInstructionView diagram={stripedRows} buildProgress={[]} onMarkRowDone={() => {}} onUndoRowDone={() => {}} />
      ) : null}
    </View>
  );
}
