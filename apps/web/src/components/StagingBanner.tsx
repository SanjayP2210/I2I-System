/**
 * The STAGING strip on every page, the sign-in page included (docs/STAGING.md). Shown when the web was built with
 * VITE_APP_ENV=staging (the staging Docker image sets it); a production build has no strip.
 */
export const isStagingBuild = (env: Record<string, unknown> = import.meta.env) => env.VITE_APP_ENV === 'staging';

export function StagingBanner() {
  if (!isStagingBuild()) return null;
  return (
    <div role="status" className="sticky top-0 z-50 bg-amber-400 px-3 py-1 text-center text-xs font-semibold text-amber-950">
      STAGING: sample data only. Do not enter real customers, prices or bank details. Emails, SMS and e-invoices are not sent.
    </div>
  );
}
