import { describe, expect, it } from 'vitest';
import {
  compareDeviceIds,
  compareForSort,
  compareVersions,
  dominates,
  dominatesStamp,
  equalVV,
  formatStamp,
  formatVV,
  get,
  join,
  Knowledge,
  meet,
  parseStamp,
  parseVV,
} from '../../src/engine/sync/vv';

const vv = (text: string) => parseVV(text) ?? new Map<string, number>();

describe('stamps', () => {
  it('orders device ids by character code', () => {
    expect(['B', 'a', '0', 'A', '9'].sort(compareDeviceIds)).toEqual(['0', '9', 'A', 'B', 'a']);
    expect(compareDeviceIds('A', 'A')).toBe(0);
    expect(compareDeviceIds('A', 'B')).toBe(-1);
    expect(compareDeviceIds('B', '0')).toBe(1);
  });

  it('reads and writes a stamp', () => {
    expect(parseStamp('A-12')).toEqual({ device: 'A', counter: 12 });
    expect(formatStamp({ device: 'A', counter: 12 })).toBe('A-12');
  });

  it.each(['A12', '', 'A-1-2', 'A--3'])('refuses %j: not exactly one "-"', (text) => {
    expect(() => parseStamp(text)).toThrow();
  });

  it.each([
    [' A -3', 'A', 3],
    ['A-  7', 'A', 7],
    ['A-+7', 'A', 7],
    ['A- +7x', 'A', 7],
    ['A-3.ydiff', 'A', 3],
    ['A-', 'A', 0],
    ['A-x9', 'A', 0],
    ['A-0x10', 'A', 0],
    ['A-2147483647', 'A', 2147483647],
    ['A-2147483648', 'A', -2147483648],
    ['A-4294967297', 'A', 1],
  ])('reads %j as device %s, number %i', (text, device, counter) => {
    expect(parseStamp(text)).toEqual({ device, counter });
  });
});

describe('knowledge', () => {
  it('is written sorted by device, zeros included', () => {
    expect(
      formatVV(
        new Map([
          ['B', 0],
          ['A', 12],
          ['0', 4],
        ]),
      ),
    ).toBe('0-4,A-12,B-0');
    expect(formatVV(new Map())).toBe('');
  });

  it('reads empty or missing text as none', () => {
    for (const text of ['', null, undefined]) {
      expect(parseVV(text)).toBeNull();
      expect(Knowledge.parse(text)).toBeNull();
    }
  });

  it('counts a device listed twice at its highest', () => {
    expect([...parseVV('A-3,B-1,A-9, A-4')!]).toEqual([
      ['A', 9],
      ['B', 1],
    ]);
  });

  it('refuses text with a bad stamp in it', () => {
    expect(() => parseVV('A-1,')).toThrow();
  });

  it('counts a missing device as 0', () => {
    expect(get(vv('A-1'), 'B')).toBe(0);
    expect(dominatesStamp(vv('A-1'), { device: 'B', counter: 0 })).toBe(true);
    expect(dominatesStamp(vv('A-1'), { device: 'B', counter: 1 })).toBe(false);
  });

  it('covers a stamp at or below its number', () => {
    expect(dominatesStamp(vv('A-5'), { device: 'A', counter: 5 })).toBe(true);
    expect(dominatesStamp(vv('A-5'), { device: 'A', counter: 6 })).toBe(false);
  });

  it.each([
    ['A-5,B-2', 'A-5', true, true],
    ['A-5', 'A-5', true, false],
    ['A-5,B-0', 'A-5', true, false],
    ['A-5', 'A-5,B-0', true, false],
    ['A-5', 'A-4,B-1', false, false],
    ['', '', true, false],
  ])('%j covers %j: %s, strictly: %s', (a, b, covers, strictly) => {
    expect(dominates(vv(a), vv(b))).toBe(covers);
    expect(dominates(vv(a), vv(b), true)).toBe(strictly);
  });

  it('joins at the higher and meets at the lower, listing every device', () => {
    const a = vv('A-5,B-2');
    const b = vv('B-3,C-1');
    expect(formatVV(join(a, b))).toBe('A-5,B-3,C-1');
    expect(formatVV(meet(a, b))).toBe('A-0,B-2,C-0');
    expect(formatVV(a)).toBe('A-5,B-2');
    expect(join(a, a)).not.toBe(a);
  });

  it('is equal when each covers the other', () => {
    expect(equalVV(vv('A-5,B-0'), vv('A-5'))).toBe(true);
    expect(equalVV(vv('A-5,B-1'), vv('A-5'))).toBe(false);
    expect(equalVV(vv('A-5'), vv('A-5,B-1'))).toBe(false);
  });

  it('Knowledge copies what it is made of, and answers as the functions do', () => {
    const counters = vv('B-2,A-1');
    const knowledge = Knowledge.of(counters);
    counters.set('A', 99);
    expect(String(knowledge)).toBe('A-1,B-2');
    expect(knowledge.get('A')).toBe(1);
    expect(knowledge.get('Z')).toBe(0);
    expect(knowledge.covers(Knowledge.parse('A-1')!)).toBe(true);
    expect(knowledge.covers(knowledge, true)).toBe(false);
    expect(knowledge.equals(Knowledge.parse('B-2,A-1,C-0')!)).toBe(true);
    expect(knowledge.equals(Knowledge.parse('B-2')!)).toBe(false);
  });
});

describe('which version is newer', () => {
  const compare = (a: string, aKnows: string, b: string, bKnows: string) =>
    compareVersions(parseStamp(a), vv(aKnows), parseStamp(b), vv(bKnows));

  it('the one whose writer had seen the other', () => {
    expect(compare('A-1', 'A-1', 'B-1', 'A-1,B-1')).toBe(-1);
    expect(compare('A-2', 'A-2,B-1', 'B-1', 'B-1')).toBe(1);
  });

  it('neither when neither had', () => {
    expect(compare('A-2', 'A-2', 'B-1', 'A-1,B-1')).toBe(0);
  });

  it('the arriving one when each covers the other, as that is checked first', () => {
    expect(compare('A-1', 'A-1,B-1', 'B-1', 'A-1,B-1')).toBe(-1);
  });
});

describe('listing order', () => {
  it.each([
    ['A-5', 'A-5', 0],
    ['A-5,B-0', 'A-5', 0],
    ['A-5', 'A-6', -1],
    ['A-10', 'A-9', 1],
    ['A-1', 'B-9', 1], // the smaller id comes later
    ['A-1,B-1', 'A-1,C-1', 1],
    ['A-1', 'A-1,B-1', -1], // one runs out first
    ['', 'A-1', -1],
    ['A-0,B-3', 'B-4', -1], // devices at 0 are left out
    ['B-1,A-2', 'A-3,B-0', -1], // sorted by id before walking
  ])('%j against %j: %i', (a, b, expected) => {
    expect(compareForSort(vv(a), vv(b))).toBe(expected);
    expect(compareForSort(vv(b), vv(a))).toBe(expected === 0 ? 0 : -expected);
  });
});
