// @vitest-environment happy-dom
// A drag that something inside a sheet has claimed (a row's reorder handle in Edit Categories, a held row in a
// reorderable list) moves that row, not the sheet: pulling it down never takes the sheet with it or closes it.
import { describe, expect, it } from 'vitest';
import { reorderable } from '../../src/ui/kit/reorder';
import { dragToDismiss } from '../../src/ui/kit/sheet-drag';

const at = (type: string, y: number) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: 10,
    clientY: y,
  });

function sheetWith(inner: HTMLElement) {
  const sheet = document.createElement('div');
  sheet.append(inner);
  document.body.append(sheet);
  const released: boolean[] = [];
  dragToDismiss(
    sheet,
    () => 'pull',
    (dismiss) => released.push(dismiss),
  );
  return { sheet, released };
}

describe('a drag claimed inside a sheet', () => {
  it('a handle that claims the pointer as it goes down keeps the sheet still', () => {
    const handle = document.createElement('button');
    handle.addEventListener('pointerdown', (e) => e.preventDefault());
    const { sheet, released } = sheetWith(handle);
    handle.dispatchEvent(at('pointerdown', 100));
    for (let y = 110; y <= 500; y += 30) handle.dispatchEvent(at('pointermove', y));
    handle.dispatchEvent(at('pointerup', 500));
    expect(sheet.style.transform).toBe('');
    expect(released).toEqual([]);
  });

  it('a row held until it lifts, then dragged down, keeps the sheet still', async () => {
    const list = document.createElement('div');
    const row = document.createElement('div');
    list.append(row, document.createElement('div'));
    const { sheet, released } = sheetWith(list);
    reorderable(list, () => {});
    row.dispatchEvent(at('pointerdown', 100));
    await new Promise((r) => setTimeout(r, 500));
    for (let y = 110; y <= 500; y += 30) row.dispatchEvent(at('pointermove', y));
    row.dispatchEvent(at('pointerup', 500));
    expect(sheet.style.transform).toBe('');
    expect(released).toEqual([]);
  });
});
