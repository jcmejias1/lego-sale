// Derive the public content files from the PRIVATE inventory (local use).
// The admin UI does the same thing in the browser when you press Save.
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { publicListings, publicSettings } from '../src/shared.js';

const privateDir = resolve(process.env.PRIVATE_REPO_DIR || '../lego-sale-private');
const inv = JSON.parse(await readFile(join(privateDir, 'data/inventory.json'), 'utf8'));
const listings = publicListings(inv);
await writeFile('content/listings.json', `${JSON.stringify(listings, null, 2)}\n`);
await writeFile('content/settings.json', `${JSON.stringify(publicSettings(inv), null, 2)}\n`);
console.log(`Derived ${listings.length} public listings from ${inv.items.length} inventory items.`);
