// The one button that folds the sidebar to a rail of its icons and opens it again. In a tab it
// sits at the end of the sidebar's head (App.tsx); on the folded rail it is our icon over the pages' icons,
// which turns into the sidebar's under the pointer, as ChatGPT's does. In the installed window it follows Back and Forward
// in the title bar, which runs above the sidebar.
import ours from '../../assets/brand/icon.svg';
import { Button, Icon, Tooltip } from '../kit';
import { keyLabel } from '../model/menubar';
import { foldSidebar } from '../ui/commands';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** `corner`: over the window's corner in a tab, on the sidebar; without it, in the title bar. */
export function SidebarToggle({ folded, corner = false }: { folded: boolean; corner?: boolean }) {
  const label = folded ? 'Expand sidebar' : 'Collapse sidebar';
  const brand = folded && corner;
  return (
    // Beside it, not under: the sidebar's pages are under it.
    <Tooltip text={`${label}  ${keyLabel('\\', MAC)}`} placement="end">
      <Button
        variant="bare"
        aria-label={label}
        className={brand ? 'k-icon-btn dd-side-toggle-brand' : 'k-icon-btn'}
        data-dd-side-toggle={corner ? 'side' : 'in-bar'}
        onPress={() => foldSidebar(!folded)}
      >
        {brand && <img src={ours} className="brand-icon" alt="" width={24} height={24} draggable={false} />}
        <Icon name="sidebar" size={16} />
      </Button>
    </Tooltip>
  );
}
