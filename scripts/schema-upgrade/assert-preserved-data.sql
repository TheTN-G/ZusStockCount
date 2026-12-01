DO $$
DECLARE
  v_workspace_id integer;
  v_outlet_id integer;
  v_product_id integer;
BEGIN
  SELECT id INTO v_workspace_id
  FROM workspaces
  WHERE owner_user_id = 'schema-upgrade-owner'
    AND name = 'Upgrade Check Workspace';
  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Workspace record was not preserved';
  END IF;

  SELECT id INTO v_outlet_id
  FROM storerooms
  WHERE storerooms.workspace_id = v_workspace_id
    AND owner_user_id = 'schema-upgrade-owner'
    AND name = 'Upgrade Check Outlet';
  IF v_outlet_id IS NULL THEN
    RAISE EXCEPTION 'Outlet record or workspace relationship was not preserved';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM store_users
    WHERE id = 'schema-upgrade-owner'
      AND name = 'Upgrade Check Owner'
      AND email = 'owner@example.invalid'
  ) OR NOT EXISTS (
    SELECT 1
    FROM store_users
    WHERE id = 'schema-upgrade-staff'
      AND name = 'Upgrade Check Staff'
      AND email = 'staff@example.invalid'
  ) THEN
    RAISE EXCEPTION 'Owner or staff account data was not preserved';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storeroom_memberships
    WHERE storeroom_id = v_outlet_id
      AND user_id = 'schema-upgrade-owner'
      AND role = 'owner'
  ) OR NOT EXISTS (
    SELECT 1
    FROM storeroom_memberships
    WHERE storeroom_id = v_outlet_id
      AND user_id = 'schema-upgrade-staff'
      AND role = 'staff'
      AND permissions = '{"stock":"view"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Owner or staff membership or permissions were not preserved';
  END IF;

  SELECT id INTO v_product_id
  FROM products
  WHERE storeroom_id = v_outlet_id
    AND name = 'Upgrade Check Product';
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'Outlet product record was not preserved';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM stock_batches
    WHERE stock_batches.product_id = v_product_id
      AND quantity = 23.5
      AND expiry_date = '2027-12-31'
      AND created_by = 'schema upgrade check'
  ) THEN
    RAISE EXCEPTION 'Stock quantity, expiry, or provenance was not preserved';
  END IF;
END $$;
