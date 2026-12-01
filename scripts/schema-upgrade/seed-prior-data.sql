BEGIN;

INSERT INTO store_users (id, name, email, role)
VALUES
  ('schema-upgrade-owner', 'Upgrade Check Owner', 'owner@example.invalid', 'owner'),
  ('schema-upgrade-staff', 'Upgrade Check Staff', 'staff@example.invalid', 'staff');

INSERT INTO workspaces (name, owner_user_id)
VALUES ('Upgrade Check Workspace', 'schema-upgrade-owner');

INSERT INTO storerooms (workspace_id, name, owner_user_id)
SELECT id, 'Upgrade Check Outlet', 'schema-upgrade-owner'
FROM workspaces
WHERE owner_user_id = 'schema-upgrade-owner';

INSERT INTO storeroom_memberships (storeroom_id, user_id, role, permissions)
SELECT storerooms.id, store_users.id, seed.role, seed.permissions
FROM storerooms
CROSS JOIN (
  VALUES
    ('schema-upgrade-owner', 'owner', NULL::jsonb),
    ('schema-upgrade-staff', 'staff', '{"stock":"view"}'::jsonb)
) AS seed(user_id, role, permissions)
JOIN store_users ON store_users.id = seed.user_id
WHERE storerooms.name = 'Upgrade Check Outlet';

INSERT INTO products (storeroom_id, name, category, storage, unit)
SELECT id, 'Upgrade Check Product', 'food', 'ambient', 'case'
FROM storerooms
WHERE name = 'Upgrade Check Outlet';

INSERT INTO stock_batches (product_id, quantity, expiry_date, created_by)
SELECT products.id, 23.5, '2027-12-31', 'schema upgrade check'
FROM products
WHERE products.name = 'Upgrade Check Product';

COMMIT;
