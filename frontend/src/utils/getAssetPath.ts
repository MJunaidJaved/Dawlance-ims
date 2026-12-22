const PRODUCTS_DIR = './assets/products/';

export function getProductImagePath(filename: string | null | undefined): string {
  if (!filename) return `${PRODUCTS_DIR}placeholder.svg`;
  return `${PRODUCTS_DIR}${filename}`;
}
