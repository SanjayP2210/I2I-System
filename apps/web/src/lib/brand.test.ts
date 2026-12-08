import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Logo } from '@/components/Logo';
import { brandAsset, documentTitle, PRODUCT_NAME } from './brand';
import { pageName } from './nav';

describe('product name and tab title', () => {
  it('uses the chosen product name', () => {
    expect(PRODUCT_NAME).toBe('I2I ERP System');
  });
  it('titles tabs "<Page name> | I2I ERP System", or the bare name without a page', () => {
    expect(documentTitle('Party Master')).toBe('Party Master | I2I ERP System');
    expect(documentTitle('  Sign in ')).toBe('Sign in | I2I ERP System');
    expect(documentTitle(undefined)).toBe('I2I ERP System');
    expect(documentTitle('')).toBe('I2I ERP System');
  });
  it('names a page after its sidebar entry, records after their list page', () => {
    expect(pageName('/')).toBe('Home');
    expect(pageName('/masters/parties')).toBe('Party Master');
    expect(pageName('/masters/parties/new')).toBe('Party Master');
    expect(pageName('/system/audit')).toBe('Audit Log');
    expect(pageName('/masters/partiesx')).toBeUndefined();
    expect(pageName('/nowhere')).toBeUndefined();
  });
});

describe('Logo', () => {
  const render = (props: Parameters<typeof Logo>[0]) => renderToStaticMarkup(createElement(Logo, props));

  it('is one labelled image whose wordmark is real text, not a picture of text', () => {
    const html = render({ variant: 'full' });
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="I2I ERP System"');
    expect(html).toContain('>I2I<');
    expect(html).toContain('>ERP System<');
    expect(html).toContain(`src="${brandAsset('i2i-mark.svg')}"`);
    expect(html).toContain('alt=""');
  });
  it('mark variant is the cube only, still labelled', () => {
    const html = render({ variant: 'mark' });
    expect(html).toContain('aria-label="I2I ERP System"');
    expect(html).not.toContain('ERP System<');
  });
  it('scales with size and keeps the cube aspect ratio', () => {
    expect(render({ variant: 'mark', size: 35 })).toMatch(/width="40" height="35"/);
  });
  it('colours come from the brand theme tokens, not hex values', () => {
    expect(render({ variant: 'full' })).toMatch(/text-brand-navy[\s\S]*text-brand-slate/);
    expect(render({ variant: 'full', tone: 'inverse' })).toContain('text-brand-mist/80');
    expect(render({ variant: 'full' })).not.toMatch(/#[0-9a-f]{6}/i);
  });
});
