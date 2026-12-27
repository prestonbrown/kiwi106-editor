<script lang="ts">
  import { ledBin } from './ledBin';

  // A 3 mm LED: dark lens when off; lit, it glows onto the panel and shows a glint.
  interface Props {
    on: boolean;
    color?: 'red' | 'green';
  }
  let { on, color = 'red' }: Props = $props();
  const bin = ledBin();
</script>

<span class={['led', `led-${color}`, { 'is-on': on }]} style:--led-bin={bin} aria-hidden="true"></span>

<style>
  .led {
    --led-lit: var(--kiwi-led-on);
    --led-dark: var(--kiwi-led-off);
    position: relative;
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.25), transparent 45%), var(--led-dark);
    box-shadow:
      inset 0 -1px 2px rgb(0 0 0 / 0.6),
      0 0 0 1.5px rgb(0 0 0 / 0.45),
      0 1px 0 1.5px rgb(255 255 255 / 0.12);
    transition:
      background 90ms,
      box-shadow 90ms;
  }

  .led-green {
    --led-lit: var(--kiwi-led-green);
    --led-dark: var(--kiwi-led-green-off);
  }

  .led.is-on {
    filter: brightness(var(--led-bin));
    background:
      radial-gradient(circle at 35% 30%, #fff 0, rgb(255 255 255 / 0.85) 12%, transparent 38%),
      radial-gradient(circle, var(--led-lit) 40%, color-mix(in srgb, var(--led-lit) 70%, #000) 100%);
    box-shadow:
      0 0 0 1.5px rgb(0 0 0 / 0.45),
      0 0 6px 1px var(--led-lit),
      0 0 14px 3px color-mix(in srgb, var(--led-lit) 45%, transparent);
  }
</style>
