// The desktop view, offered to the phone view on a computer whose window is wide again (view-offer.ts): a computer
// squeezed under 512px got the phone, and once there is room the desktop is a tap away. Never a swap: its Switch waits
// while an edit is open, and its close button puts it away until the window narrows and widens again. Switching keeps the
// person's place (engine/prefs/place.ts) and no choice, so a narrow window gets the phone again next time.
import { viewHref } from '../../engine/prefs/site';
import { withPlace } from '../../engine/prefs/place';
import { here, useDevice, useUiMemory } from '../context';
import { type OfferBar, useEditOpen, useOfferBar, useViewOffer } from '../../views/view-offer';
import { ToastClose } from './toast-close';

export function ViewOfferBar() {
  const device = useDevice();
  const memory = useUiMemory();
  const offer = useOfferBar(useViewOffer(device.view, 'phone'));
  if (!offer.drawn) return null;
  return (
    <Bar
      offer={offer}
      onSwitch={() =>
        location.assign(withPlace(viewHref(device.site, 'desktop', location.pathname, location.search), here(memory)))
      }
    />
  );
}

function Bar({ offer, onSwitch }: { offer: OfferBar; onSwitch: () => void }) {
  const editing = useEditOpen();
  return (
    <div
      ref={offer.bar}
      className="view-offer"
      data-leaving={offer.leaving || undefined}
      inert={offer.leaving}
      role="status"
    >
      <span className="view-offer-words">
        {editing
          ? 'Finish what you are editing to switch to the desktop view.'
          : 'This window has room for the desktop view.'}
      </span>
      <button type="button" className="primary view-offer-switch" disabled={editing} onClick={onSwitch}>
        Desktop view
      </button>
      <ToastClose onClose={offer.close} />
    </div>
  );
}
