CREATE TABLE IF NOT EXISTS tracker_showcase_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  is_enabled boolean NOT NULL DEFAULT true,
  mode varchar(20) NOT NULL DEFAULT 'hybrid',
  auto_strategy varchar(30) NOT NULL DEFAULT 'smart_mix',
  badge_text varchar(120) NOT NULL DEFAULT 'WHILE YOU WAIT FOR YOUR PARCEL',
  heading varchar(255) NOT NULL DEFAULT 'Upgrade Your Wrist Game Before Delivery',
  subheading varchar(500) NOT NULL DEFAULT 'Explore trending timepieces & bestsellers picked for our shoppers — tap any piece to view details.',
  cta_label varchar(80) NOT NULL DEFAULT 'Explore Store',
  cta_url varchar(255) NOT NULL DEFAULT '/products',
  category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
  max_items integer NOT NULL DEFAULT 8,
  manual_product_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamp NOT NULL DEFAULT now()
);
