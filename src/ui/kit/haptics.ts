// A short tap on confirmation, where the browser allows one. Safari has no vibration API; iOS 17.4+
// gives a haptic when a native switch (`<input type=checkbox switch>`) is toggled by a tap, so a hidden
// one is toggled from inside the tap's handler. Android Chrome has navigator.vibrate. Elsewhere: nothing.

let label: HTMLLabelElement | null = null;

/** Callers check the person's haptics setting first. */
export function tap() {
  try {
    if (navigator.vibrate?.(10)) return;
    if (!label) {
      label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('switch', '');
      // Out of the Tab order: it is hidden from everyone, so a keyboard must never land on it (axe aria-hidden-focus).
      box.tabIndex = -1;
      label.append(box);
      document.body.append(label);
    }
    label.click();
  } catch {
    // No haptics here; the save is unaffected.
  }
}
