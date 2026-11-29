ALTER TABLE addresses ADD COLUMN IF NOT EXISTS full_name varchar(255);
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS usage_limit integer;
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS per_customer_limit integer;
