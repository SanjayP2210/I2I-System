import * as path from 'path';
import { scanDir, tenantModels } from '../src/common/tenant-scan';
const root = path.join(__dirname, '..');
const f = scanDir(path.join(root, 'src'), tenantModels(path.join(root, 'prisma', 'schema.prisma')));
for (const x of f) console.log(`${x.file}:${x.line}  ${x.text}`);
console.log(`${f.length} lookups by id without a tenant`);
