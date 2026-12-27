// Back and Forward, at the very start of the title bar, which runs the window's whole width above the sidebar, as a
// browser's and VS Code's do: nothing the sidebar does (shown, folded, dragged wider) moves them. Drawn only in the
// installed window (installed.ts): a tab has the browser's own, which do the same (router.ts follows its history).
// Cmd-[ and Cmd-] work in both (Titlebar.tsx); the arrows point the way the page reads.
import { keyLabel } from '../model/menubar';
import { useOwnWindow } from '../ui/installed';
import { goBack, goForward, useTrail } from '../ui/router';
import { Button, Icon } from '../kit';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function PageNav() {
  const { canBack, canForward } = useTrail();
  const own = useOwnWindow();
  if (!own) return null;
  return (
    <div className="dd-page-navs">
      <Button
        variant="bare"
        isDisabled={!canBack}
        aria-label="Back"
        title={`Back  ${keyLabel('[', MAC)}`}
        onPress={goBack}
        className="dd-quiet dd-page-nav"
      >
        <Icon name="chevron-left" size={14} className="dd-mirror" />
      </Button>
      <Button
        variant="bare"
        isDisabled={!canForward}
        aria-label="Forward"
        title={`Forward  ${keyLabel(']', MAC)}`}
        onPress={goForward}
        className="dd-quiet dd-page-nav"
      >
        <Icon name="chevron-right" size={14} className="dd-mirror" />
      </Button>
    </div>
  );
}
