import { expect, it } from 'vitest';
import { filterExtractors, groupByInitial, highlight, parseExtractors } from './platforms';

const all = parseExtractors(['10film', 'arccast', 'Arcova:playlist (CURRENTLY BROKEN)', '', 'zorvid', 'zorvid']);

it('reads names and the broken mark, each name once', () => {
  expect(all).toEqual([
    { name: '10film', broken: false },
    { name: 'arccast', broken: false },
    { name: 'Arcova:playlist', broken: true },
    { name: 'zorvid', broken: false },
  ]);
});

it('groups by initial without case; digits go under #', () => {
  expect(groupByInitial(all).map((g) => [g.initial, g.items.length])).toEqual([['#', 1], ['A', 2], ['Z', 1]]);
});

it('searches without case; blank finds all', () => {
  expect(filterExtractors(all, ' ARC ').map((e) => e.name)).toEqual(['arccast', 'Arcova:playlist']);
  expect(filterExtractors(all, ' ')).toBe(all);
  expect(filterExtractors(all, 'a.c')).toEqual([]);
});

it('highlights every match and keeps the original case', () => {
  expect(highlight('ArcArc:x', 'arc')).toEqual([{ text: 'Arc', hit: true }, { text: 'Arc', hit: true }, { text: ':x', hit: false }]);
  expect(highlight('arc', '')).toEqual([{ text: 'arc', hit: false }]);
});