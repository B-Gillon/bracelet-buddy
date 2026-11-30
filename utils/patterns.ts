import { supabase } from './supabaseClient';
import { normalizeStripes, stripesField } from './stripes';
import { lacksColumn, withOptionalColumn, STRIPES_NOT_ONLINE, NAME_TAKEN } from './cloudSchema';
import type { BuildSnapshot } from './buildSnapshot';
import { PatternConfig, DualGrid, PatternGrid, Stripe, RowTechniques, BuildProgress } from '../types/pattern';

// Displays the database-generated identity as a fixed 6-digit code
// (e.g. "000001"), rather than a raw integer - the underlying column
// itself stays a plain incrementing bigint.
export function formatPatternNumber(displayNumber: number): string {
  return String(displayNumber).padStart(6, '0');
}

export type SavedPatternSummary = {
  clientId: string;
  displayNumber: number;
  name: string;
  type: string;
  colorCount: number;
  palette: (string | null)[];
  cols: number;
  rows: number;
  updatedAt: number;
  createdAt: number;
  gridMain: PatternGrid;
  gridGap: PatternGrid;
  stripes: Stripe[];
};

export type StartedPatternSummary = SavedPatternSummary & {
  buildStartedAt: number;
};

// What a list card needs, besides stripes (left out if the database has no such
// column yet).
const SUMMARY_COLUMNS =
  'client_id, display_number, name, type, color_count, palette, cols, rows, updated_at, created_at, grid_main, grid_gap';

// Upserts by (user_id, client_id) - matches the unique constraint on the
// table, so re-saving the same pattern updates the existing row rather
// than creating a duplicate. This is the one function used by both a
// normal Save and a "Save As New" (the caller just passes a config with a
// fresh id for the latter).
//
// Selects display_number back after the upsert - without this, callers
// have no way to know the database-assigned number, which is what the
// "New Bracelet" -> "Bracelet #NNNNNN" auto-rename on first save depends
// on.
//
// Deliberately a SEPARATE query after the upsert, not .select() chained
// directly onto it. Postgres's RETURNING clause reflects the row exactly
// as written by the INSERT itself - display_number is still null at that
// point, since assign_display_number is an AFTER INSERT trigger that runs
// (and does its own UPDATE) once the INSERT has already completed. A
// chained .select() therefore always saw null on a pattern's first save,
// which is why the auto-rename never fired. Querying separately, after the
// upsert has resolved, sees the trigger's committed update.
export async function savePattern(
  userId: string,
  config: PatternConfig,
  dualGrid: DualGrid
): Promise<{ displayNumber: number | null; error: string | null }> {
  const row = {
    user_id: userId,
    client_id: config.id,
    name: config.name,
    type: config.type,
    color_count: config.colorCount,
    palette: config.palette,
    cols: config.cols,
    rows: config.rows,
    grid_main: dualGrid.main,
    grid_gap: dualGrid.gap,
    updated_at: new Date(config.updatedAt).toISOString(),
  };
  const upsert = (values: object) =>
    supabase.from('patterns').upsert(values, { onConflict: 'user_id,client_id' });

  let { error: upsertError } = await upsert({ ...row, stripes: dualGrid.stripes ?? [] });

  // A database without the stripes column can still take a pattern that has
  // none. One with stripes is refused, so they are never dropped silently.
  if (lacksColumn(upsertError, 'stripes')) {
    if (dualGrid.stripes?.length) return { displayNumber: null, error: STRIPES_NOT_ONLINE };
    ({ error: upsertError } = await upsert(row));
  }

  if (upsertError) {
    // The unique index on (user_id, lower(name)) raises a raw Postgres
    // unique-violation here if a name collision slipped past the live
    // check (e.g. two tabs saving at once) - translate it into the same
    // kid-friendly message the live check shows.
    const message = upsertError.code === '23505'
      ? NAME_TAKEN
      : upsertError.message;
    return { displayNumber: null, error: message };
  }

  const { data, error: selectError } = await supabase
    .from('patterns')
    .select('display_number')
    .eq('user_id', userId)
    .eq('client_id', config.id)
    .single();

  if (selectError) return { displayNumber: null, error: selectError.message };

  return { displayNumber: data?.display_number ?? null, error: null };
}

// Scoped to the caller's own patterns by RLS (no SECURITY DEFINER needed,
// unlike is_username_taken - that one has to see across all users, this
// only ever needs to see the signed-in user's own rows). excludeClientId
// lets a normal re-save of an already-named pattern not flag itself.
export async function isPatternNameTaken(
  userId: string,
  name: string,
  excludeClientId?: string
): Promise<{ taken: boolean; error: string | null }> {
  // Compares case-insensitively in JS rather than an ilike() filter - ilike
  // treats % and _ in the name as wildcards, which would misfire on a
  // bracelet literally named e.g. "50% Chevron".
  const { data, error } = await supabase
    .from('patterns')
    .select('client_id, name')
    .eq('user_id', userId)
    .is('deleted_at', null);

  if (error) return { taken: false, error: error.message };

  const trimmedLower = name.trim().toLowerCase();
  const taken = (data ?? []).some(
    row => row.client_id !== excludeClientId && row.name.trim().toLowerCase() === trimmedLower
  );
  return { taken, error: null };
}

// Soft delete - sets deleted_at rather than removing the row, so nothing is
// actually erased from the database. listPatterns() and isPatternNameTaken()
// both filter deleted_at is null, so a deleted pattern disappears from My
// Designs and its name immediately becomes reusable (the unique index is a
// partial index scoped to deleted_at is null for the same reason).
export async function deletePattern(
  userId: string,
  clientId: string
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('patterns')
    .update({ deleted_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('client_id', clientId);

  return { error: error ? error.message : null };
}

// Deliberately excludes grid_main/grid_gap - the list view only needs
// metadata for the cards, not the full (potentially large) grid data for
// every saved pattern.
export async function listPatterns(
  userId: string
): Promise<{ patterns: SavedPatternSummary[] | null; error: string | null }> {
  const { data, error } = await withOptionalColumn('stripes', include =>
    supabase
      .from('patterns')
      .select(include ? `${SUMMARY_COLUMNS}, stripes` : SUMMARY_COLUMNS)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('display_number', { ascending: true }));

  if (error) return { patterns: null, error: error.message };

  const patterns: SavedPatternSummary[] = ((data ?? []) as any[]).map(row => ({
    clientId: row.client_id,
    displayNumber: row.display_number,
    name: row.name,
    type: row.type,
    colorCount: row.color_count,
    palette: row.palette,
    cols: row.cols,
    rows: row.rows,
    updatedAt: new Date(row.updated_at).getTime(),
    createdAt: new Date(row.created_at).getTime(),
    gridMain: row.grid_main,
    gridGap: row.grid_gap,
    stripes: normalizeStripes(row.stripes, row.cols),
  }));

  return { patterns, error: null };
}

// Marks the first time this pattern's Build Center page is opened. The
// `.is('build_started_at', null)` filter is what makes this idempotent -
// once set, later calls (e.g. re-opening the same pattern from the picker)
// simply match zero rows and no-op, so the original "first started"
// timestamp is never overwritten. There's no separate "completed" state
// yet - the step-by-step instructions themselves aren't built, so "started"
// is the only status Build Center can actually track today.
export async function markBuildStarted(
  userId: string,
  clientId: string
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('patterns')
    .update({ build_started_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('client_id', clientId)
    .is('build_started_at', null);

  return { error: error ? error.message : null };
}

// Build Center's picker - only patterns with a build_started_at set (see
// markBuildStarted). Ordered most-recently-started first, unlike My
// Designs' display_number ordering - this is meant to read as a "continue
// building" list, not a catalog, so what you touched most recently should
// surface first.
export async function listStartedPatterns(
  userId: string
): Promise<{ patterns: StartedPatternSummary[] | null; error: string | null }> {
  const { data, error } = await withOptionalColumn('stripes', include =>
    supabase
      .from('patterns')
      .select(`${SUMMARY_COLUMNS}, build_started_at${include ? ', stripes' : ''}`)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .not('build_started_at', 'is', null)
      .order('build_started_at', { ascending: false }));

  if (error) return { patterns: null, error: error.message };

  const patterns: StartedPatternSummary[] = ((data ?? []) as any[]).map(row => ({
    clientId: row.client_id,
    displayNumber: row.display_number,
    name: row.name,
    type: row.type,
    colorCount: row.color_count,
    palette: row.palette,
    cols: row.cols,
    rows: row.rows,
    updatedAt: new Date(row.updated_at).getTime(),
    createdAt: new Date(row.created_at).getTime(),
    gridMain: row.grid_main,
    gridGap: row.grid_gap,
    stripes: normalizeStripes(row.stripes, row.cols),
    buildStartedAt: new Date(row.build_started_at).getTime(),
  }));

  return { patterns, error: null };
}

export async function loadPattern(
  userId: string,
  clientId: string
): Promise<{ config: PatternConfig | null; dualGrid: DualGrid | null; error: string | null }> {
  const { data, error } = await supabase
    .from('patterns')
    .select('*')
    .eq('user_id', userId)
    .eq('client_id', clientId)
    .maybeSingle();

  if (error) return { config: null, dualGrid: null, error: error.message };
  if (!data) return { config: null, dualGrid: null, error: 'Pattern not found.' };

  const config: PatternConfig = {
    id: data.client_id,
    name: data.name,
    type: data.type as PatternConfig['type'],
    colorCount: data.color_count,
    palette: data.palette,
    cols: data.cols,
    rows: data.rows,
    createdAt: new Date(data.created_at).getTime(),
    updatedAt: new Date(data.updated_at).getTime(),
  };

  const dualGrid: DualGrid = {
    main: data.grid_main,
    gap: data.grid_gap,
    ...stripesField(normalizeStripes(data.stripes, data.cols)),
  };

  return { config, dualGrid, error: null };
}

// Lighter-weight than loadPattern - just the two Build Center instruction
// columns, used by useBuildProgress so it doesn't need to pull the full
// grid data (BuildCenterScreen may already have that separately, from
// either "Yes, Build It!" or its own loadPattern call).
export async function loadBuildProgress(
  userId: string,
  clientId: string
): Promise<{ rowTechniques: RowTechniques | null; buildProgress: BuildProgress | null; error: string | null }> {
  const { data, error } = await supabase
    .from('patterns')
    .select('row_techniques, build_progress')
    .eq('user_id', userId)
    .eq('client_id', clientId)
    .maybeSingle();

  if (error) return { rowTechniques: null, buildProgress: null, error: error.message };
  if (!data) return { rowTechniques: null, buildProgress: null, error: 'Pattern not found.' };

  return {
    rowTechniques: data.row_techniques ?? null,
    buildProgress: data.build_progress ?? null,
    error: null,
  };
}

// Whole-array replace for both columns at once - simpler than tracking
// per-row diffs, and cheap enough for a debounced auto-save (see
// hooks/useBuildProgress.ts) since these arrays are small (one entry per
// pattern row, not per diamond).
export async function saveBuildProgress(
  userId: string,
  clientId: string,
  rowTechniques: RowTechniques,
  buildProgress: BuildProgress
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('patterns')
    .update({ row_techniques: rowTechniques, build_progress: buildProgress })
    .eq('user_id', userId)
    .eq('client_id', clientId);

  return { error: error ? error.message : null };
}

// The saved build (see utils/buildSnapshot.ts). Kept apart from the progress
// columns, which are rewritten on every marked row.
export async function loadBuildSnapshot(
  userId: string,
  clientId: string
): Promise<{ snapshot: unknown; error: string | null }> {
  const { data, error } = await supabase
    .from('patterns')
    .select('build_snapshot')
    .eq('user_id', userId)
    .eq('client_id', clientId)
    .maybeSingle();

  return { snapshot: data?.build_snapshot ?? null, error: error ? error.message : null };
}

export async function saveBuildSnapshot(
  userId: string,
  clientId: string,
  snapshot: BuildSnapshot | null
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('patterns')
    .update({ build_snapshot: snapshot })
    .eq('user_id', userId)
    .eq('client_id', clientId);

  return { error: error ? error.message : null };
}
