<script lang="ts">
  // A round pot with a white pointer: drag up and down, scroll, or use the arrow keys.
  interface Props {
    value: number;
    max: number;
    label: string;
    onchange: (v: number) => void;
    size?: number;
  }
  let { value, max, label, onchange, size = 38 }: Props = $props();

  const SWEEP = 300;
  const DRAG_PX = 160;
  const angle = $derived(-SWEEP / 2 + (value / max) * SWEEP);
  let from: { y: number; value: number } | null = null;

  const put = (v: number) => onchange(Math.round(Math.max(0, Math.min(max, v))));

  function key(e: KeyboardEvent) {
    const step: Record<string, number> = { ArrowUp: 16, ArrowRight: 16, ArrowDown: -16, ArrowLeft: -16 };
    if (!(e.key in step)) return;
    put(value + step[e.key]);
    e.preventDefault();
  }
</script>

<div
  class="knob"
  style:width="{size}px"
  style:height="{size}px"
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={max}
  aria-valuenow={value}
  title="{label}: {value} of {max}"
  onpointerdown={(e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    from = { y: e.clientY, value };
  }}
  onpointermove={(e) => from && put(from.value + ((from.y - e.clientY) / DRAG_PX) * max)}
  onpointerup={() => (from = null)}
  onpointercancel={() => (from = null)}
  onkeydown={key}
  onwheel={(e) => {
    e.preventDefault();
    put(value + (e.deltaY < 0 ? 64 : -64));
  }}
>
  <span class="knob-pointer" style:transform="rotate({angle}deg)"></span>
</div>

<style>
  .knob {
    position: relative;
    border-radius: 50%;
    cursor: ns-resize;
    touch-action: none;
    background: var(--knob-face);
    box-shadow:
      0 5px 7px rgb(0 0 0 / 0.6),
      inset 0 1px 0 rgb(255 255 255 / 0.16);
  }

  .knob:focus-visible {
    outline: 2px solid var(--kiwi-blue-stripe);
    outline-offset: 2px;
  }

  .knob-pointer {
    position: absolute;
    inset: 0;
  }

  .knob-pointer::after {
    content: '';
    position: absolute;
    left: calc(50% - 1px);
    top: 1px;
    width: 2px;
    height: 36%;
    background: #fff;
  }
</style>
