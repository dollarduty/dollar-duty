// A list the reader reorders by dragging a row's grip, or with the keyboard (focus the grip, Enter, arrows): react-aria's
// GridList with drag and drop. Each row is the grip, then whatever `children` draws for it.
import type { ReactNode } from 'react';
import { Button as AriaButton, GridList, GridListItem, useDragAndDrop } from 'react-aria-components';
import { Icon } from './icons';

export function SortableList<K extends string>({
  label,
  items,
  textOf,
  onMove,
  isDisabled,
  className,
  rowClassName,
  gripClassName,
  children,
}: {
  label: string;
  items: readonly K[];
  /** The row's name, read out and carried as the drag's text. */
  textOf: (key: K) => string;
  /** Moves the `moving` rows before or after `target`. */
  onMove: (moving: K[], target: K, position: 'before' | 'after') => void;
  isDisabled?: boolean;
  className?: string;
  rowClassName?: string;
  gripClassName?: string;
  children: (key: K) => ReactNode;
}) {
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((k) => ({ 'text/plain': textOf(k as K) })),
    onReorder: (e) => {
      if (e.target.dropPosition === 'on') return;
      onMove([...e.keys] as K[], e.target.key as K, e.target.dropPosition);
    },
    isDisabled,
  });
  return (
    <GridList
      aria-label={label}
      items={items.map((id) => ({ id }))}
      dragAndDropHooks={dragAndDropHooks}
      className={className}
    >
      {({ id }) => (
        <GridListItem id={id} textValue={textOf(id)} className={rowClassName}>
          <AriaButton slot="drag" className={gripClassName} aria-label={`Move ${textOf(id)}`}>
            <Icon name="menu" size={12} />
          </AriaButton>
          {children(id)}
        </GridListItem>
      )}
    </GridList>
  );
}
