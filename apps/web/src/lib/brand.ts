import { useEffect } from 'react';

/** Product name as shown to users (docs/01_DECISIONS.md #1). */
export const PRODUCT_NAME = 'I2I ERP System';

/** Browser tab title: "<Page name> | I2I ERP System", or the bare product name when there is no page name. */
export function documentTitle(page?: string | null): string {
  const name = page?.trim();
  return name ? `${name} | ${PRODUCT_NAME}` : PRODUCT_NAME;
}

/** Sets the browser tab title for the current page. */
export function useDocumentTitle(page?: string | null) {
  useEffect(() => {
    document.title = documentTitle(page);
  }, [page]);
}

/** URL of a logo file in public/brand (copied from the repo's brand/ folder), honouring Vite's base path. */
export const brandAsset = (file: string) => `${import.meta.env.BASE_URL}brand/${file}`;
