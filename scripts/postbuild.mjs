// GitHub Pages helpers: SPA fallback (404.html) and the custom domain file.
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(import.meta.dirname, '..', 'dist');
fs.copyFileSync(path.join(dist, 'index.html'), path.join(dist, '404.html'));
const domain = process.env.PAGES_DOMAIN ?? 'trump.lidorkalfon.com';
if (domain) fs.writeFileSync(path.join(dist, 'CNAME'), domain + '\n');
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
console.log('postbuild: 404.html, CNAME', domain || '(none)');
