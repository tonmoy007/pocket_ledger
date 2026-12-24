import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A Paper Portal renders at the nearest Portal.Host. PaperProvider's own host sits above
// DatabaseProvider, so a bottom sheet that saves (quick add) crashed with "useDatabase must be
// used inside a ready DatabaseProvider" until the root layout added a host inside it.
describe('root layout portal host', () => {
  const layout = readFileSync(join(__dirname, '../../app/_layout.tsx'), 'utf8');

  it('mounts a Portal.Host inside DatabaseProvider, around the navigation stack', () => {
    const database = layout.indexOf('<DatabaseProvider');
    const host = layout.indexOf('<Portal.Host>');
    const stack = layout.indexOf('<Stack ');
    const hostEnd = layout.indexOf('</Portal.Host>');
    const databaseEnd = layout.indexOf('</DatabaseProvider>');
    expect(database).toBeGreaterThan(-1);
    expect(host).toBeGreaterThan(database);
    expect(stack).toBeGreaterThan(host);
    expect(hostEnd).toBeGreaterThan(stack);
    expect(databaseEnd).toBeGreaterThan(hostEnd);
  });
});
