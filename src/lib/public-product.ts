/**
 * The product columns customers may see. Cost price and the supplier-order
 * fields stay on the server (migration 053 also hides them from the public
 * database key), so the storefront must select exactly these.
 */
export const PUBLIC_PRODUCT_COLUMNS =
  "id, title, description, price_standard, price_member, image_url, image_urls, is_active, show_on_site, sort_order, created_at, updated_at";
