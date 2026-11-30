// Coping with a database that has not had a newer column added, and what the
// Saved box says when a cloud save fails.

export type DbError = { code?: string; message: string };

export const STRIPES_NOT_ONLINE = "Stripes can't be saved online yet.";
export const NAME_TAKEN = 'You already have a bracelet with that name - try another one.';

// 42703: a query named a column the table lacks. PGRST204: a write did.
export function lacksColumn(error: DbError | null | undefined, column: string): boolean {
  if (!error || (error.code !== '42703' && error.code !== 'PGRST204')) return false;
  return new RegExp(`\\b${column}\\b`).test(error.message);
}

// Runs the query with the column, and again without it if the database lacks it.
export async function withOptionalColumn<T extends { error: DbError | null }>(
  column: string,
  run: (include: boolean) => PromiseLike<T>
): Promise<T> {
  const result = await run(true);
  return lacksColumn(result.error, column) ? run(false) : result;
}

// Shown under "Saved on This Device". Nothing retries a failed save, so this
// must not say that anything will.
export function savedOnDeviceText(error: string): string {
  const reason =
    error === STRIPES_NOT_ONLINE
      ? "Stripes can't be saved online yet, so this pattern is saved only on this device."
      : error === NAME_TAKEN
        ? `${NAME_TAKEN} It's saved only on this device.`
        : "It isn't saved online. Press Save later to try again.";
  return `${reason} Want to build this bracelet now?`;
}
