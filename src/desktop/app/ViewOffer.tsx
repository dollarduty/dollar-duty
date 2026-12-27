// The phone view, offered when this window is squeezed narrower than the desktop has room for (src/views/view-offer.ts):
// a bar at the top of the window that the page makes room for, never a swap. Its Switch waits while an edit is open, so
// nothing typed is lost; its close button puts it away until the window widens and narrows again. Switching keeps the
// person's place (model/place.ts) and no choice: once the window is wide again, the main page opens the desktop as before.
import { type OfferBar, useEditOpen, useOfferBar, useViewOffer } from '../../views/view-offer';
import { useDevice } from '../data/context';
import { Button, IconButton, Text } from '../kit';
import { phoneHref } from './AccountMenu';

export function ViewOffer() {
  const device = useDevice();
  const offer = useOfferBar(useViewOffer(device.view, 'desktop'));
  if (!offer.drawn) return null;
  return <Bar offer={offer} onSwitch={() => window.location.assign(phoneHref(device.site))} />;
}

function Bar({ offer, onSwitch }: { offer: OfferBar; onSwitch: () => void }) {
  const editing = useEditOpen();
  return (
    <div
      ref={offer.bar}
      className="dd-view-offer"
      data-leaving={offer.leaving || undefined}
      inert={offer.leaving}
      role="status"
    >
      <Text className="dd-view-offer-words">
        {editing
          ? 'Finish what you are editing to switch to the phone view.'
          : 'This window is narrow. The phone view fits it better.'}
      </Text>
      <Button variant="primary" isDisabled={editing} onPress={onSwitch}>
        Phone view
      </Button>
      <IconButton icon="close" label="Close" size={12} onPress={offer.close} />
    </div>
  );
}
