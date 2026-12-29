// The app's name at the sidebar's head, in smooth letters of one even stroke: Dollar in the sidebar's text colour, Duty in
// the brand's orange (chrome.css). A capital is 146 units tall and stands on y = 0; the box has as much room over the
// capitals as the y's tail takes under them, so centring the box centres the capitals.
const DOLLAR =
  'M21 -133H47.4A52.2 52.2 0 0 1 99.6 -80.8V-65.2A52.2 52.2 0 0 1 47.4 -13H21A8 8 0 0 1 13 -21V-125A8 8 0 0 1 21 -133ZM168.2 -87H177A29.6 29.6 0 0 1 206.6 -57.4V-42.6A29.6 29.6 0 0 1 177 -13H168.2A29.6 29.6 0 0 1 138.6 -42.6V-57.4A29.6 29.6 0 0 1 168.2 -87ZM245.6 -133V-13M284.6 -133V-13M353.2 -87H362A29.6 29.6 0 0 1 391.6 -57.4V-42.6A29.6 29.6 0 0 1 362 -13H353.2A29.6 29.6 0 0 1 323.6 -42.6V-57.4A29.6 29.6 0 0 1 353.2 -87ZM391.6 -87V-13M430.6 -87V-13M430.6 -57.4A29.6 29.6 0 0 1 460.2 -87';
const DUTY =
  'M547.2 -133H573.6A52.2 52.2 0 0 1 625.8 -80.8V-65.2A52.2 52.2 0 0 1 573.6 -13H547.2A8 8 0 0 1 539.2 -21V-125A8 8 0 0 1 547.2 -133ZM664.8 -87V-42.6A29.6 29.6 0 0 0 694.4 -13H703.2A29.6 29.6 0 0 0 732.8 -42.6M732.8 -87V-13M783.5 -121.3V-33A20 20 0 0 0 803.5 -13M771.8 -87H807.5M846.5 -87V-42.6A29.6 29.6 0 0 0 876.1 -13H884.9A29.6 29.6 0 0 0 914.5 -42.6M914.5 -87V-0.6A29.6 29.6 0 0 1 884.9 29H856.5';

export function Wordmark() {
  return (
    <svg className="dd-side-name" role="img" aria-label="Dollar Duty" viewBox="0 -188 928 230">
      <path d={DOLLAR} />
      <path className="dd-side-name-duty" d={DUTY} />
    </svg>
  );
}
