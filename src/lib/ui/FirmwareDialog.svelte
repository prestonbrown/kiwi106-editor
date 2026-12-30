<script lang="ts">
  import type { Firmware } from '../protocol/firmware';
  import { app } from '../state.svelte';
  import { backupJob } from './backup.svelte';
  import { Confirm } from './confirm.svelte';
  import { firmwareJob as job } from './firmwareJob.svelte';
  import FirmwarePanel from './FirmwarePanel.svelte';

  const KIND = { boot: 'Boot loader', program: 'Program' } as const;
  const stop = new Confirm();
  let dialog: HTMLDialogElement;
  let fileInput = $state<HTMLInputElement>();

  const open = $derived(job.step !== 'closed');
  const file = $derived(job.file);
  /** The synth has been let go of, and may be in load mode. */
  const loading = $derived(job.step === 'load' || job.step === 'check' || job.step === 'restart');
  /** What to say when program 2.07 would run on a boot loader that is too old, or that nobody knows. */
  const bootWarning = $derived.by(() => {
    const boot = job.files.find((f) => f.kind === 'boot');
    if (!job.files.some((f) => f.kind === 'program' && Number(f.version) >= 2.07)) return '';
    const version = boot ? boot.version : (job.before?.boot ?? null);
    if (version !== null) return Number(version) < 2.03 ? `Program 2.07 needs boot loader 2.03, not ${version}. Add its Boot file.` : '';
    return boot ? '' : 'Program 2.07 needs boot loader 2.03. Add the Boot file unless the synth has it.';
  });

  function compared(f: Firmware): string {
    const has = f.kind === 'boot' ? job.before?.boot : job.before?.program;
    if (!has) return '';
    if (!f.version) return `Installed: ${has}`;
    if (Number(f.version) === Number(has)) return `Installed: ${has}, the same`;
    return Number(f.version) < Number(has) ? `Installed: ${has}, newer than this file` : `Installed: ${has}`;
  }

  const time = (seconds: number) => (seconds > 90 ? `about ${Math.round(seconds / 60)} minutes` : `about ${seconds} seconds`);

  function show(): void {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }
  $effect(show);
</script>

<!-- Only the keys close it. A browser closes a modal dialog on a second Escape whatever the page says, so it opens again. -->
<dialog bind:this={dialog} class="firmware-dialog" aria-labelledby="firmware-title" oncancel={(e) => e.preventDefault()} onclose={show}>
  {#if open}
    <div class="firmware-body">
      <h2 id="firmware-title">Update firmware</h2>

      {#if job.step === 'choose'}
        <p>Choose the Boot file, the Prog file, or both. They come from Kiwitechnics.</p>
        <div class="firmware-row">
          <button class={{ 'is-primary': !job.files.length }} onclick={() => fileInput?.click()}>Choose files</button>
          <input bind:this={fileInput} type="file" multiple accept=".syx,.SYX" aria-label="Firmware files" hidden onchange={(e) => (job.add([...(e.currentTarget.files ?? [])]), (e.currentTarget.value = ''))} />
        </div>
        {#each job.refused as why (why)}<p class="firmware-bad" role="alert">{why}</p>{/each}
        {#if job.files.length}
          <ul class="firmware-files">
            {#each job.files as f (f.kind)}
              <li>
                <b>{KIND[f.kind]}{f.version ? ` ${f.version}` : ''}</b>
                <span>{f.name}</span>
                <span class="firmware-good">File is complete and undamaged</span>
                <span class="firmware-dim">{compared(f)}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if !job.before}<p class="firmware-dim">Connect the synth first to see which versions it has.</p>{/if}
        {#if bootWarning}<p class="firmware-warn">{bootWarning}</p>{/if}
        <div class="firmware-row">
          <button class="is-primary" disabled={!job.files.length} onclick={() => job.prepare()}>Next</button>
          <button onclick={() => job.close()}>Cancel</button>
        </div>
      {:else if job.step === 'prepare'}
        <p>Before you start:</p>
        <ol>
          <li>Back up the stored sounds.</li>
          <li>Note the settings on the Global page.</li>
          <li>Store the sound you are working on, if you want to keep it.</li>
          <li>Stop drum machines, DAWs and other programs that send MIDI to the synth.</li>
          <li>Keep the computer awake and plugged in.</li>
        </ol>
        <div class="firmware-row">
          <button disabled={!backupJob.canRun || app.demo} onclick={() => backupJob.backUp()}>Back up now</button>
          {#if backupJob.doing}
            <progress max="1" value={backupJob.progress}></progress>
            <button onclick={() => backupJob.cancel()}>Stop backup</button>
          {/if}
        </div>
        {#if !app.client}<p class="firmware-dim">To back up, cancel and connect the synth first. If it is in load mode, switch it off and on.</p>{/if}
        {#if backupJob.report}<p class={['firmware-report', { 'firmware-bad': backupJob.report.bad }]} role="status">{backupJob.report.text}</p>{/if}
        <label class="firmware-pick">
          <span class="kp-legend">MIDI output to the Kiwi-106</span>
          <select bind:value={job.output}>
            <option value="" disabled>Choose a port</option>
            {#each app.outputs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
          </select>
        </label>
        {#if job.blocked}<p class="firmware-warn">{job.blocked}</p>{/if}
        <div class="firmware-row">
          <button class="is-primary" disabled={!job.output || !!job.blocked} onclick={() => job.start()}>Start</button>
          <button onclick={() => job.choose()}>Back</button>
          <button onclick={() => job.close()}>Cancel</button>
        </div>
      {:else if job.step === 'load' && file}
        <h3>{KIND[file.kind]}: put the synth in load mode</h3>
        {#if job.again}
          <p class="firmware-bad" role="alert">{job.error || 'The file did not arrive.'}</p>
          {#if file.kind === 'program'}
            <p>The synth can still load it. Send the same file again.</p>
          {:else}
            <p>Try the same file again. If the synth does not start, ask Kiwitechnics for help.</p>
          {/if}
          <label class="firmware-pick">
            <span class="kp-legend">MIDI output to the Kiwi-106</span>
            <select bind:value={job.output}>
              <option value="" disabled>Choose a port</option>
              {#each app.outputs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </select>
          </label>
        {/if}
        <ol>
          <li>Switch the synth off.</li>
          <li>Hold <b>LOAD</b> and switch it on. LOAD is the right one of the three buttons at the right, marked OCTAVE RANGE on the Kiwi overlay.</li>
          <li>Let go, and confirm here. The editor cannot see load mode.</li>
        </ol>
        <FirmwarePanel lights="load" />
        <div class="firmware-row">
          <!-- The second press of a double-click on the key before this one confirms nothing. -->
          <button class="is-primary" disabled={!job.output} onclick={(e) => e.detail < 2 && job.send()}>It is in load mode: send</button>
          {#if job.canGoBack}<button onclick={() => job.back()}>Back</button>{/if}
        </div>
      {:else if job.step === 'sending' && file}
        <h3>Sending the {KIND[file.kind].toLowerCase()}</h3>
        <p class="firmware-warn">Do not switch the synth off. Do not unplug anything.</p>
        <progress class="firmware-progress" max={file.bytes.length} value={job.sent} aria-label="Sent"></progress>
        <p role="status">{Math.floor((100 * job.sent) / file.bytes.length)}%, {time(job.secondsLeft)} left</p>
        <FirmwarePanel lights={file.kind} done={job.sent / file.bytes.length} />
        <p class="firmware-dim">This window stays open until it is done.</p>
      {:else if job.step === 'check' && file}
        <h3>Is the SAVE light on?</h3>
        <p>SAVE is the left one of the three buttons at the right, marked ON/OFF on the Kiwi overlay. Wait until it stays on.</p>
        <FirmwarePanel lights="accepted" />
        <div class="firmware-row">
          <button class="is-primary" onclick={() => job.light(true)}>Yes, it stays on</button>
          <button onclick={() => job.light(false)}>No</button>
        </div>
      {:else if job.step === 'restart'}
        <h3>Restart the synth</h3>
        <ol>
          <li>Switch the synth off.</li>
          <li>Switch it on without holding anything.</li>
          <li>Wait until it has started.</li>
        </ol>
        <div class="firmware-row">
          <button class="is-primary" onclick={() => job.restarted()}>It has restarted</button>
        </div>
      {:else if job.step === 'done'}
        {#if job.connecting}
          <p role="status">Connecting</p>
        {:else if job.after}
          <h3>Connected again</h3>
          <table class="firmware-versions">
            <thead><tr><th></th><th>Before</th><th>Now</th></tr></thead>
            <tbody>
              <tr><th>Program</th><td>{job.before?.program ?? '--'}</td><td>{job.after.program}</td></tr>
              <tr><th>Boot loader</th><td>{job.before?.boot ?? '--'}</td><td>{job.after.boot}</td></tr>
            </tbody>
          </table>
          <p>Play an A and check the tuning. If it is off, set FINE TUNE on the Global page.</p>
        {:else}
          <p class="firmware-bad" role="alert">{app.error || 'The Kiwi-106 did not answer.'}</p>
          <p>Check the version on the synth's display, then try again.</p>
        {/if}
        <div class="firmware-row">
          {#if !job.after}<button class="is-primary" disabled={job.connecting} onclick={() => job.reconnect()}>Try again</button>{/if}
          <button class={{ 'is-primary': !!job.after }} disabled={job.connecting} onclick={() => job.close()}>Close</button>
        </div>
      {/if}

      {#if loading}
        <div class="firmware-row firmware-stop">
          <button onclick={() => stop.press('stop') && job.close()}>{stop.armed('stop') ? 'Press again to stop' : 'Stop the update'}</button>
          <span class="firmware-dim">If you stop, switch the synth off and on before you use it.</span>
        </div>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .firmware-dialog {
    width: min(42em, 94vw);
    max-height: 92vh;
    padding: 0;
    background: var(--color-panel);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    font-family: var(--font-print);
    line-height: 1.5;
  }

  .firmware-dialog::backdrop {
    background: rgb(0 0 0 / 0.6);
  }

  .firmware-body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 20px 24px;
  }

  .firmware-body :is(h2, h3, p, ol, ul) {
    margin: 0;
  }

  .firmware-body h2 {
    font-size: 18px;
  }

  .firmware-body h3 {
    font-size: 15px;
  }

  .firmware-body ol {
    padding-left: 20px;
  }

  .firmware-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .firmware-pick {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 100%;
  }

  .firmware-pick .kp-legend {
    text-align: left;
  }

  .firmware-pick select {
    max-width: 100%;
  }

  .firmware-files {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0;
    list-style: none;
  }

  .firmware-files li {
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }

  .firmware-progress {
    width: 100%;
    height: 18px;
    accent-color: var(--color-accent);
  }

  .firmware-versions {
    border-collapse: collapse;
    text-align: left;
  }

  .firmware-versions :is(th, td) {
    padding: 2px 18px 2px 0;
  }

  .firmware-report {
    white-space: pre-line;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .firmware-stop {
    width: 100%;
    padding-top: 12px;
    border-top: 1px solid var(--color-border);
  }

  .firmware-dim {
    color: var(--color-text-dim);
    font-size: 13px;
  }

  .firmware-good {
    color: var(--color-ok);
  }

  .firmware-warn {
    color: var(--color-warn);
    font-weight: 700;
  }

  .firmware-bad {
    color: var(--color-error);
    overflow-wrap: anywhere;
  }

  @media (pointer: coarse) {
    .firmware-body button {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
