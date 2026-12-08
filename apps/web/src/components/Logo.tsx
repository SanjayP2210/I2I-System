import { brandAsset, PRODUCT_NAME } from '@/lib/brand';
import { cn } from './ui';

/** The mark's artwork box (brand/i2i-mark.svg viewBox), used to keep its aspect ratio. */
const MARK_W = 200;
const MARK_H = 175;

export interface LogoProps {
  /** full: cube + "I2I ERP System" wordmark. mark: cube only. */
  variant?: 'full' | 'mark';
  /** Height of the cube in px. The wordmark scales with it. */
  size?: number;
  /** default: for light backgrounds. inverse: for dark backgrounds such as the sidebar. */
  tone?: 'default' | 'inverse';
  className?: string;
}

/**
 * I2I ERP System logo. The cube is the brand SVG; the wordmark is real text in Space Grotesk,
 * so it stays sharp at any size. Assistive tech reads the whole logo as one image named "I2I ERP System".
 */
export function Logo({ variant = 'full', size = 40, tone = 'default', className }: LogoProps) {
  const inverse = tone === 'inverse';
  return (
    <span
      role="img"
      aria-label={PRODUCT_NAME}
      className={cn('inline-flex shrink-0 items-center', className)}
      style={{ gap: Math.round(size * 0.2) }}
    >
      <img
        src={brandAsset('i2i-mark.svg')}
        alt=""
        width={Math.round((size * MARK_W) / MARK_H)}
        height={size}
        draggable={false}
        className="shrink-0 select-none"
      />
      {variant === 'full' && (
        <span className="whitespace-nowrap font-display leading-none tracking-tight" style={{ fontSize: Math.round(size * 0.42) }}>
          <span className={cn('font-bold', inverse ? 'text-white' : 'text-brand-navy')}>I2I</span>{' '}
          <span className={cn('font-normal', inverse ? 'text-brand-mist/80' : 'text-brand-slate')}>ERP System</span>
        </span>
      )}
    </span>
  );
}
