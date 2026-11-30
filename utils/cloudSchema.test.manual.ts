// A database missing a newer column, and the Saved box's wording.
import {
  lacksColumn, withOptionalColumn, savedOnDeviceText, STRIPES_NOT_ONLINE, NAME_TAKEN, type DbError,
} from './cloudSchema';

type Check = (name: string, ok: boolean, detail?: string) => void;

export async function cloudSchemaTests(check: Check) {
  const read = { code: '42703', message: 'column patterns.stripes does not exist' };
  const write = { code: 'PGRST204', message: "Could not find the 'stripes' column of 'patterns' in the schema cache" };
  check('missing column: reading', lacksColumn(read, 'stripes'));
  check('missing column: writing', lacksColumn(write, 'stripes'));
  check('missing column: a different column', !lacksColumn(read, 'build_snapshot'));
  check('missing column: only a whole name', !lacksColumn(read, 'stripe'));
  check('missing column: other errors', !lacksColumn({ code: '23505', message: 'stripes' }, 'stripes'));
  check('missing column: offline', !lacksColumn({ message: 'TypeError: Failed to fetch' }, 'stripes'));
  check('missing column: no error', !lacksColumn(null, 'stripes'));

  const calls = async (errors: (DbError | null)[]) => {
    const seen: boolean[] = [];
    const result = await withOptionalColumn('stripes', async include => {
      seen.push(include);
      return { error: errors[seen.length - 1] };
    });
    return { seen: seen.join(), error: result.error };
  };
  check('optional column: present', (await calls([null])).seen === 'true');
  const retried = await calls([read, null]);
  check('optional column: absent, asked again without', retried.seen === 'true,false' && !retried.error);
  const other = await calls([{ message: 'offline' }]);
  check('optional column: other errors are not retried', other.seen === 'true' && other.error?.message === 'offline');

  const texts = [STRIPES_NOT_ONLINE, NAME_TAKEN, 'TypeError: Failed to fetch'].map(savedOnDeviceText);
  check('saved box: no promise to sync', texts.every(t => !/sync|we'll/i.test(t)), texts.join(' / '));
  check('saved box: says why for stripes', texts[0].startsWith("Stripes can't be saved online yet"));
  check('saved box: says why for a taken name', texts[1].startsWith(NAME_TAKEN));
  check('saved box: otherwise says to save again', texts[2].includes('Press Save later'));
}
