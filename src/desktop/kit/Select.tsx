// A choice of one from a short list (react-aria's Select: a button showing the choice, a list under it, arrow keys and
// typing a letter to move). Values are simple (text, numbers, yes/no, null) and unique; the list keys items by value, not
// by place, so an option added or removed above another doesn't give that other a new id (react-aria refuses that change).
import type { CSSProperties } from 'react';
import { Button, ListBox, ListBoxItem, Select as AriaSelect, SelectValue } from 'react-aria-components';
import { Popover } from './Popover';
import { Icon } from './icons';

type Choice = string | number | boolean | null;
const keyOf = (value: Choice): string => `${typeof value}:${String(value)}`;

export function Select<const Value extends Choice>({
  options,
  value,
  onChange,
  isDisabled,
  style,
  className,
  'aria-label': label,
}: {
  options: readonly (readonly [Value, string])[];
  value: Value;
  onChange: (value: Value) => void;
  isDisabled?: boolean;
  style?: CSSProperties;
  className?: string;
  'aria-label': string;
}) {
  const chosen = options.find(([v]) => v === value);
  return (
    <AriaSelect
      aria-label={label}
      selectedKey={chosen ? keyOf(chosen[0]) : null}
      onSelectionChange={(key) => {
        const option = options.find(([v]) => keyOf(v) === String(key));
        if (option) onChange(option[0]);
      }}
      isDisabled={isDisabled}
      className={className ? `k-select ${className}` : 'k-select'}
      style={style}
    >
      <Button className="k-btn k-btn-normal k-select-button">
        <SelectValue className="k-select-value" />
        <Icon name="caret" size={10} />
      </Button>
      <Popover placement="bottom start">
        <ListBox className="k-menu">
          {options.map(([v, text]) => {
            const key = keyOf(v);
            return (
              <ListBoxItem key={key} id={key} textValue={text} className="k-menu-item">
                {text}
              </ListBoxItem>
            );
          })}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
