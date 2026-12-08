// Where a site image path is stored locally: data/images/<sha1 of path><ext>.
// Shared by the downloader and the overlay's image protocol.
import crypto from 'node:crypto';
import path from 'node:path';

export function imageFile(imagesDir, sitePath) {
  const clean = sitePath.replace(/[?#].*$/, '');
  const ext = (path.extname(clean) || '.img').toLowerCase();
  return path.join(imagesDir, crypto.createHash('sha1').update(clean).digest('hex') + ext);
}
