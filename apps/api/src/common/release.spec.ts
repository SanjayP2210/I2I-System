import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..', '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** 6g: the production release path keeps its order and its gates (static checks on the scripts and the workflow). */
describe('production release path (6g)', () => {
  const release = read('infra/production/release.sh');
  const workflow = read('.github/workflows/deploy-production.yml');

  it('the release script backs up, migrates, checks drift, and only then starts the containers', () => {
    const at = (s: string) => release.indexOf(s);
    const order = ['backup.sh', 'dc build', 'dc run --rm migrate\n', 'migrate migrate check', 'dc up -d'].map(at);
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(release).toContain('APP_ENV');
    expect(release).toMatch(/SCHEMA_CHECK/);
    expect(release).toContain('health/ready');
    expect(release).toContain('set -eu');
  });

  it('the image has a drift check command, and the API and worker still refuse to start on drift', () => {
    const entry = read('apps/api/docker/entrypoint.sh');
    expect(entry).toContain('migrate diff --from-url');
    expect(entry).toMatch(/migrate\) if \[ "\$\{2:-\}" = "check" \]/);
    expect(entry).toMatch(/api\) check_schema;/);
    expect(entry).toMatch(/worker\) check_schema;/);
  });

  it('the deploy workflow is manual, needs CI on a commit of main, waits on the production environment, and holds no secret', () => {
    expect(workflow).toMatch(/on:\s*\n\s*workflow_dispatch:/);
    expect(workflow).not.toMatch(/\n\s*push:/);
    expect(workflow).toContain('environment: production');
    expect(workflow).toContain('is-ancestor');
    expect(workflow).toContain('--workflow ci.yml');
    expect(workflow).toContain('release.sh');
    // Every secret is read from the secrets store, never written in the file.
    expect(workflow).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/);
    expect([...workflow.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort()).toEqual(['PROD_DIR', 'PROD_HOST', 'PROD_SSH_KEY', 'PROD_SSH_KNOWN_HOSTS', 'PROD_USER']);
  });

  it('the onboarding script prints the password and never writes a file', () => {
    const script = read('apps/api/src/onboarding/onboard-cli.ts');
    expect(script).toContain('console.log');
    expect(script).not.toMatch(/writeFile|createWriteStream|appendFile|fs\./);
    const lib = read('apps/api/src/onboarding/onboard.ts');
    expect(read('apps/api/docker/entrypoint.sh')).toContain('onboard) shift');
    expect(lib).not.toMatch(/writeFile|createWriteStream|appendFile|console\./);
  });
});
