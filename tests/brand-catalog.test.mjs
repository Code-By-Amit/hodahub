import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrandCatalog } from '../src/lib/brand-order.js';
import { cacheCatalogRead } from '../src/lib/catalog-cache.js';

test('registered and legacy spellings share one brand URL and accurate counts', () => {
  const registered = [{ id: 'omega', name: 'Omeg_a', slug: 'omeg-a', sortOrder: 1 }];
  const rows = [{ brandRelId: 'omega', brandRelName: 'Omeg_a', brandRelSlug: 'omeg-a', images: ['watch.jpg'] }, { brandText: 'OMEG_A' }, { brandText: 'Omeg_a' }];
  const result = buildBrandCatalog(rows, registered);
  assert.equal(result.length, 1);
  assert.equal(result[0].slug, 'omeg-a');
  assert.equal(result[0].productCount, 3);
  assert.equal(result[0].sortOrder, 1);
  assert.equal(result[0].image, 'watch.jpg');
});
test('legacy slug allocation never steals registered custom URLs', () => {
  const registered = [{ id: 'a', name: 'Different Brand', slug: 'omeg-a' }];
  const result = buildBrandCatalog([{ brandText: 'Omeg a' }, { brandRelId: 'a', brandRelName: 'Different Brand', brandRelSlug: 'omeg-a' }], registered);
  assert.deepEqual(new Set(result.map((brand) => brand.slug)), new Set(['omeg-a', 'omeg-a-2']));
});

test('grouped rows retain ranked covers, aliases and counts across categories', () => {
  const registered = [{ id: 'omega', name: 'Omeg_a', slug: 'omega-watches', logoUrl: 'logo.jpg' }];
  const rows = [
    { brandText: 'OMEG_A', productCount: 14, image: 'winner.jpg' },
    { brandRelId: 'omega', brandText: 'Omega', productCount: 8, image: 'other.jpg' },
    { brandRelId: 'omega', productCount: 3, image: null },
    { brandText: '  ', productCount: 11, image: 'ignored.jpg' },
  ];
  const result = buildBrandCatalog(rows, registered);
  assert.equal(result.length, 1);
  assert.equal(result[0].productCount, 25);
  assert.equal(result[0].image, 'winner.jpg');
  assert.equal(result[0].slug, 'omega-watches');
  assert.deepEqual(new Set(result[0].aliases), new Set(['Omeg_a', 'OMEG_A', 'Omega']));
  assert.equal(buildBrandCatalog([rows[2]], registered)[0].image, 'logo.jpg');
});

test('simultaneous catalog requests share a read and failures never poison the cache', async () => {
  let reads = 0;
  const load = cacheCatalogRead(async () => {
    reads++;
    if (reads === 1) throw new Error('temporary failure');
    return reads;
  });
  await assert.rejects(load(), /temporary failure/);
  assert.deepEqual(await Promise.all([load(), load(), load()]), [2, 2, 2]);
  load.clear();
  assert.equal(await load(), 3);
});
