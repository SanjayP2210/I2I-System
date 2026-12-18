import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

/**
 * 6f2 tenant sweep: finds every Prisma lookup, update or delete of ONE row by its id that does not also name the
 * company (tenantId) in the same where. Used by tenant-scope.spec.ts, which fails when a new one appears.
 * A line that has to look a row up by id alone (a table with no tenantId, or the tenant itself) carries
 * "// tenant-scan: ok <reason>" on the line before the call.
 */
const ONE_ROW = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'update', 'delete', 'upsert', 'updateMany', 'deleteMany']);

/** Names of the models that have a tenantId column, from schema.prisma. */
export function tenantModels(schemaPath: string): Set<string> {
  const out = new Set<string>();
  let model = '';
  for (const line of fs.readFileSync(schemaPath, 'utf8').split(/\r?\n/)) {
    const m = /^model (\w+) \{/.exec(line);
    if (m) model = m[1];
    else if (model && /^\s+tenantId\s+String/.test(line)) out.add(model[0].toLowerCase() + model.slice(1));
    else if (line.startsWith('}')) model = '';
  }
  return out;
}

export interface Finding { file: string; line: number; text: string }

const hasKey = (o: ts.ObjectLiteralExpression, key: string) => o.properties.some((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name.getText() === key);
const hasSpread = (o: ts.ObjectLiteralExpression) => o.properties.some((p) => ts.isSpreadAssignment(p));

export function scanSource(file: string, source: string, models: Set<string>): Finding[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const lines = source.split(/\r?\n/);
  const found: Finding[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const method = n.expression.name.text;
      const target = n.expression.expression;
      const model = ts.isPropertyAccessExpression(target) ? target.name.text : '';
      if (ONE_ROW.has(method) && models.has(model) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
        const where = n.arguments[0].properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === 'where');
        if (where && ts.isObjectLiteralExpression(where.initializer)) {
          const w = where.initializer;
          // A spread (...this.where(u, ctx)) is a scope built by the service; its own test covers it.
          if (hasKey(w, 'id') && !hasKey(w, 'tenantId') && !hasSpread(w)) {
            const line = sf.getLineAndCharacterOfPosition(n.getStart()).line;
            if (!/tenant-scan: ok/.test(lines[line - 1] ?? '') && !/tenant-scan: ok/.test(lines[line] ?? '')) found.push({ file, line: line + 1, text: lines[line].trim().slice(0, 140) });
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

export function scanDir(dir: string, models: Set<string>): Finding[] {
  const out: Finding[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.ts$/.test(e.name) && !/\.(spec|e2e-spec)\.ts$/.test(e.name)) out.push(...scanSource(path.relative(dir, p).replace(/\\/g, '/'), fs.readFileSync(p, 'utf8'), models));
    }
  };
  walk(dir);
  return out;
}
