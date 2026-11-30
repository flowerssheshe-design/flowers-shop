-- The public (anon) and logged-in customer keys may read products, but not the
-- cost price or the supplier-order fields. Staff and server code use the
-- service role and still see every column.
-- The storefront selects exactly these columns (src/lib/public-product.ts).

revoke select on public.products from anon, authenticated;

grant select (
  id, title, description, price_standard, price_member, image_url, image_urls,
  is_active, show_on_site, sort_order, created_at, updated_at
) on public.products to anon, authenticated;
