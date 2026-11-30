// A larger touch area with no change to how a control looks (web): an invisible
// layer over the control, spread onto it with {...tapTarget(...)}.
//
// Each direction pair is
//   nothing  grow evenly until 44 px,
//   a number the same, but no further than this on each side,
//   [a, b]   exactly this far before (left or top) and after.
// Where controls sit side by side, keep each within half the gap between them,
// so that no touch area covers another. Distances are from the control's outer
// edge; `border` is its border width.
export const TOUCH = 44;

export type Reach = number | [number, number] | undefined;

const added = new Set<string>();

export function tapTarget(x?: Reach, y?: Reach, border = 1): object {
  if (typeof document === 'undefined') return {};
  const sides = (reach: Reach): [string, string] => {
    // CSS places the layer from inside the border
    if (Array.isArray(reach)) return [`${-reach[0] - border}px`, `${-reach[1] - border}px`];
    const even = `min(0px, calc((100% - ${TOUCH}px) / 2))`;
    const value = reach === undefined ? even : `max(${-reach - border}px, ${even})`;
    return [value, value];
  };
  const [left, right] = sides(x);
  const [top, bottom] = sides(y);
  const name = [x, y].map(v => (v === undefined ? 'a' : Array.isArray(v) ? v.join('_') : `m${v}`)).join('-') + `-${border}`;
  if (!added.has(name)) {
    added.add(name);
    const style = document.createElement('style');
    style.textContent =
      // the layer is placed against the control, so the control must not be static
      `[data-tap="${name}"]{position:relative;z-index:1}` +
      `[data-tap="${name}"]::after{content:"";position:absolute;left:${left};right:${right};top:${top};bottom:${bottom}}`;
    document.head.appendChild(style);
  }
  return { dataSet: { tap: name } };
}
