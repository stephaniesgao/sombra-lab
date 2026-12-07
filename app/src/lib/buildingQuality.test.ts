import { expect, it } from 'vitest';
import { heightNeedsReview, reviewBuildingHeight } from './buildingQuality';

it('quarantines suspect housing heights without guessing corrected units', () => {
  expect(reviewBuildingHeight({ h: 830, src: 'nht2017' })).toEqual({ h: null, h_raw: 830, src: 'nht2017', height_status: 'needs_review' });
  expect(heightNeedsReview(280, 'nht2017')).toBe(true);
  expect(heightNeedsReview(Infinity, 'tejido')).toBe(true);
});

it('preserves valid towers and existing unknown heights', () => {
  const tower = { h: 221.4, src: 'tejido' };
  expect(reviewBuildingHeight(tower)).toBe(tower);
  expect(reviewBuildingHeight({ h: null, src: 'nht2017' }).h).toBeNull();
});
