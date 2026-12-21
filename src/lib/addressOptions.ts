import { KOLLURU_BLOCKS, KOLLURU_FLOORS } from './economics';
import type { PickerOption } from '../components/SearchableNumberPicker';

export const BLOCK_PICKER_OPTIONS: PickerOption[] = KOLLURU_BLOCKS.map((blk) => {
  const num = blk.replace(/\D/g, '');
  return {
    value: blk,
    label: blk,
    searchText: `${num} b${num} block ${num}`,
  };
});

export const FLOOR_PICKER_OPTIONS: PickerOption[] = KOLLURU_FLOORS.map((fl) => ({
  value: fl,
  label: fl === 'Ground' ? 'Ground' : `Floor ${fl}`,
  searchText: fl === 'Ground' ? '0 g ground grnd' : `${fl} f${fl} floor ${fl}`,
}));

export function getDoorPickerOptions(selectedFloor: string): PickerOption[] {
  const floorNums = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];
  const preferred: PickerOption[] = [];
  const rest: PickerOption[] = [];

  const groundDoors = ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08'];
  for (const code of groundDoors) {
    const opt: PickerOption = { value: code, label: code, searchText: `ground ${code} ${code.slice(1)}` };
    if (selectedFloor === 'Ground') {
      preferred.push(opt);
    } else {
      rest.push(opt);
    }
  }

  for (const fl of floorNums) {
    for (let u = 1; u <= 8; u++) {
      const code = `${fl}${String(u).padStart(2, '0')}`;
      const opt: PickerOption = { value: code, label: code, searchText: `door flat ${code} floor ${fl}` };
      if (selectedFloor === fl) {
        preferred.push(opt);
      } else {
        rest.push(opt);
      }
    }
  }

  return [...preferred, ...rest];
}
