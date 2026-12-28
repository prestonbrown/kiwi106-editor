// The full backup and restore under way, kept here so that it outlives the Library page.

import { PROTECT_ON, readBackup, type RestoreResult, writeBackup } from '../midi/backup';
import { type Backup, backupFileName, buildBackup, parseBackup, STORED, type StoredKind } from '../protocol/backup';
import { globalsText } from '../protocol/global';
import { app } from '../state.svelte';
import { saveFile } from './download';

export interface Report {
  text: string;
  /** The slots the text is about, by name. */
  slots: { title: string; names: string[] }[];
  bad: boolean;
}

const report = (text: string, bad = false, slots: Report['slots'] = []): Report => ({ text, bad, slots: slots.filter((s) => s.names.length) });
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

class BackupJob {
  doing = $state<'' | 'Backing up' | 'Restoring'>('');
  progress = $state(0);
  /** The file chosen for restoring. */
  opened = $state.raw<{ name: string; backup: Backup } | null>(null);
  report = $state.raw<Report | null>(null);
  /** The last backup made, so that it can be saved again. */
  made = $state.raw<{ name: string; bytes: Uint8Array; settings: { name: string; bytes: Uint8Array } | null } | null>(null);
  private canceled = false;

  get canRun(): boolean {
    return !this.doing && app.canReadNames;
  }

  cancel(): void {
    this.canceled = true;
  }

  private hooks(client: unknown) {
    return {
      canceled: () => this.canceled || app.client !== client,
      progress: (done: number, total: number) => (this.progress = done / total),
    };
  }

  private async run(doing: 'Backing up' | 'Restoring', work: Parameters<typeof app.slotJob>[0]): Promise<void> {
    this.doing = doing;
    this.progress = 0;
    this.canceled = false;
    this.report = null;
    try {
      await app.slotJob(work);
    } catch (e) {
      app.fail(e);
      // What was already reported stands; the error shows beside it.
      this.report ??= report(e instanceof Error ? e.message : String(e), true);
    } finally {
      this.doing = '';
    }
  }

  private remember(kind: StoredKind, index: number, data: Uint8Array): void {
    if (kind !== 'patch') app.slotStored(kind, index, STORED[kind].name(data));
  }

  async backUp(save: (bytes: Uint8Array, name: string) => Promise<string> = saveFile): Promise<void> {
    if (!this.canRun) return;
    this.made = null;
    await this.run('Backing up', async (client) => {
      const hooks = this.hooks(client);
      const { backup, globals, failed, gaveUp } = await readBackup(client, hooks);
      if (!backup) {
        if (app.client !== client) this.report = report('Connection changed: no backup saved', true);
        else if (this.canceled) this.report = report('Canceled: no backup saved');
        else
          this.report = report(gaveUp ? 'The Kiwi-106 stopped answering: no backup saved' : 'No backup saved', true, [
            { title: 'No good reply', names: failed },
          ]);
        return null;
      }
      for (const kind of ['pattern', 'sequence'] as const) for (const [i, data] of backup[kind]) this.remember(kind, i, data);
      const name = backupFileName(new Date(), app.demo);
      const settings = globals && { name: name.replace('.syx', '-settings.txt'), bytes: new TextEncoder().encode(globalsText(globals)) };
      this.made = { name, bytes: buildBackup(backup, client.deviceId), settings };
      const unread = settings ? '' : ' They could not be read.';
      await this.save(this.made, save, `Global settings are not included.${unread}`);
      return null;
    });
  }

  /** Saves a file this job made, and reports where it went or why it did not. */
  async save(file: { name: string; bytes: Uint8Array }, save: typeof saveFile = saveFile, note = ''): Promise<void> {
    try {
      this.report = report((await save(file.bytes, file.name)) + (note && `\n${note}`));
    } catch (e) {
      this.report = report(`Not saved. ${e instanceof Error ? e.message : String(e)}`, true);
    }
  }

  async open(file: File): Promise<void> {
    if (this.doing) return;
    this.opened = null;
    this.report = this.made = null;
    try {
      this.opened = { name: file.name, backup: parseBackup(new Uint8Array(await file.arrayBuffer())) };
    } catch (e) {
      this.report = report(`${file.name}: ${e instanceof Error ? e.message : String(e)}`, true);
    }
  }

  close(): void {
    this.opened = null;
  }

  async restore(kinds: readonly StoredKind[]): Promise<void> {
    const opened = this.opened;
    if (!opened || !this.canRun || !kinds.length) return;
    if (kinds.includes('patch') && app.library.changes.size) {
      this.report = report('Write or discard the library changes first', true);
      return;
    }
    this.made = null;
    await this.run('Restoring', async (client) => {
      let current: Uint8Array | null = null;
      let done = 0;
      try {
        const result = await writeBackup(client, opened.backup, kinds, {
          ...this.hooks(client),
          wrote: (kind, index, { stored }) => {
            done++;
            if (app.client !== client || !stored) return;
            this.remember(kind, index, stored);
            if (kind !== 'patch') return;
            app.library.holds(new Map([[index, stored]]));
            app.library.drop(index);
            if (index === app.currentIndex) current = stored;
          },
        });
        this.report = summary(result, opened.backup.holdsGlobals, app.client !== client);
        this.opened = null;
      } catch (e) {
        this.report = report(`Restore stopped after ${count(done, 'slot')}: ${e instanceof Error ? e.message : String(e)}`, true);
      }
      return current;
    });
  }
}

const STOPPED = {
  canceled: 'Canceled',
  protected: PROTECT_ON,
  silent: 'The Kiwi-106 stopped answering',
};

function summary(r: RestoreResult, hasGlobals: boolean, disconnected: boolean): Report {
  const parts = [`${r.verified} of ${count(r.total, 'slot')} restored and checked`];
  if (disconnected) parts.unshift('Connection changed');
  else if (r.stopped) parts.unshift(STOPPED[r.stopped]);
  if (hasGlobals) parts.push('global settings skipped');
  return report(parts.join(' · '), r.verified < r.total, [
    { title: 'Differ', names: r.differ },
    { title: 'Not checked', names: r.unchecked },
  ]);
}

export const backupJob = new BackupJob();
