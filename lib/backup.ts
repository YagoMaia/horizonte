import storage from '@/lib/storage';
import {
  BACKUP_FIELDS,
  STRING_BACKUP_FIELDS,
  backupKey,
  validateBackup,
} from '@/lib/backupSchema';

export { BACKUP_FIELDS, backupKey, validateBackup };
export type { BackupDataV2, BackupEnvelopeV2 } from '@/lib/backupSchema';

export async function createBackup() {
  const fields = Object.keys(BACKUP_FIELDS);
  const entries = await storage.multiGet(fields.map(backupKey));
  const data = Object.fromEntries(
    fields.map((field, i) => [
      field,
      entries[i][1] === null
        ? null
        : STRING_BACKUP_FIELDS.has(field)
          ? entries[i][1]
          : JSON.parse(entries[i][1]!),
    ]),
  );
  data.accounts ??= [];
  data.transactions ??= [];
  return { version: '2.0', timestamp: new Date().toISOString(), data: validateBackup({ data }) };
}

export async function restoreBackup(input: unknown) {
  const data = validateBackup(input);
  const keys = Object.keys(BACKUP_FIELDS).map(backupKey);
  const previous = await storage.multiGet(keys);
  const writes: [string, string][] = [];
  const removals: string[] = [];
  for (const field of Object.keys(BACKUP_FIELDS)) {
    if (data[field] === null) removals.push(backupKey(field));
    else {
      writes.push([
        backupKey(field),
        STRING_BACKUP_FIELDS.has(field) ? String(data[field]) : JSON.stringify(data[field]),
      ]);
    }
  }
  try {
    if (writes.length > 0) await storage.multiSet(writes);
    if (removals.length > 0) await storage.multiRemove(removals);
  } catch (error) {
    // Restore the previous snapshot on a recoverable storage failure.
    const prevWrites = previous.filter((entry): entry is [string, string] => entry[1] !== null);
    const prevRemovals = previous.filter(([, value]) => value === null).map(([key]) => key);
    if (prevWrites.length > 0) await storage.multiSet(prevWrites);
    if (prevRemovals.length > 0) await storage.multiRemove(prevRemovals);
    throw error;
  }
}
