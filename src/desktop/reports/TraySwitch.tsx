// A report card's switch between a few ways to show it (the Spending report's lens, Outflow Over Time's mode): the
// budget's rows control in words, on its tray, the chosen word's card gliding to the next.
import { slidePressed } from '../ui/sliding';

export function TraySwitch<Id extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control, as the budget's rows control, not a form's fieldset
    <div ref={slidePressed} className="dd-rows-control dd-rows-tray dd-spend-lens" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => o.id !== value && onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
