// A choice of one from a short list (react-aria's Select: a button showing the choice, a list under it, arrow keys and
// typing a letter to move). Values can be anything; the list keys them by place.
import type { CSSProperties } from 'react';
import { Button, ListBox, ListBoxItem, Select as AriaSelect, SelectValue } from 'react-aria-components';
import { Popover } from './Popover';
import { Icon } from './icons';

export function Select<const Value>({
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
  const at = options.findIndex(([v]) => v === value);
  return (
    <AriaSelect
      aria-label={label}
      selectedKey={at < 0 ? null : String(at)}
      onSelectionChange={(key) => key !== null && onChange(options[Number(key)][0])}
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
          {options.map(([, text], i) => (
            <ListBoxItem key={text} id={String(i)} textValue={text} className="k-menu-item">
              {text}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
