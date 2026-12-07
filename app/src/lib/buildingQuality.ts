/** Conservative review thresholds, not replacement height estimates. */
export function heightNeedsReview(h: unknown, source: unknown): boolean {
  return typeof h === 'number' && (!Number.isFinite(h) || h <= 0 || h > (source === 'nht2017' ? 100 : 300));
}

/** Preserve source evidence while preventing unreviewed outliers from casting enormous shadows. */
export function reviewBuildingHeight<P extends Record<string, any>>(properties: P): P {
  if (!heightNeedsReview(properties.h, properties.src)) return properties;
  return { ...properties, h_raw: properties.h, h: null, height_status: 'needs_review' };
}
