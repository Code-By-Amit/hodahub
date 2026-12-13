export function publicProductSpecifications(specifications) {
  if (!Array.isArray(specifications)) return [];
  return specifications.filter((spec) => {
    if (typeof spec?.label !== 'string') return false;
    return !/sku|stockkeepingunit/i.test(spec.label.replace(/[^a-z0-9]/gi, ''));
  });
}
