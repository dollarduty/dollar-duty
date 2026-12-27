// A segmented control's thumb slides to the option chosen, as iOS's does, instead of jumping. Put `ref={segmented}` on
// any `.segmented` box: it measures the button marked `.on` and hands its place to the CSS (--thumb-x, --thumb-w), which
// draws the thumb behind the buttons and springs it across. It follows the choice, the box's size (Dynamic Type,
// turning the phone) and right to left by itself. Until it has measured, the chosen button keeps its own background.

export function segmented(box: HTMLElement | null): (() => void) | undefined {
  if (!box) return;
  let first = true;
  const place = () => {
    const on = box.querySelector<HTMLElement>(':scope > button.on');
    if (!on) {
      box.dataset.thumb = 'none';
      return;
    }
    // From the box's own left edge, right to left too; widths in layout pixels, so a scaling page transition can't skew it.
    const scale = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1;
    const x = (on.getBoundingClientRect().left - box.getBoundingClientRect().left) / (scale || 1) - box.clientLeft;
    box.style.setProperty('--thumb-x', `${x}px`);
    box.style.setProperty('--thumb-w', `${on.offsetWidth}px`);
    // The first place, and a resize, set the thumb where it belongs without sliding it there.
    box.dataset.thumb = first ? 'still' : 'slide';
    first = false;
  };
  const still = () => {
    first = true;
    place();
  };
  place();
  const classes = new MutationObserver(place);
  classes.observe(box, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  const size = new ResizeObserver(still);
  size.observe(box, { box: 'border-box' });
  return () => {
    classes.disconnect();
    size.disconnect();
  };
}
