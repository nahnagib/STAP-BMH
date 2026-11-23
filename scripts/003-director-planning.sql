BEGIN;
SET search_path TO stap,public;
CREATE FUNCTION valid_seasonality(input jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE item jsonb; total integer:=0; amount integer;
BEGIN
 IF jsonb_typeof(input)<>'array' OR jsonb_array_length(input)<>12 THEN RETURN false; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(input) LOOP
  IF jsonb_typeof(item)<>'number' OR item::text !~ '^\d+$' OR length(item::text)>5 THEN RETURN false; END IF;
  amount:=(item::text)::integer; IF amount>10000 THEN RETURN false; END IF; total:=total+amount;
 END LOOP;
 RETURN total=10000;
END $$;
CREATE TABLE branch_target (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year,
 company_id uuid NOT NULL, segment_id uuid NOT NULL, branch_id uuid NOT NULL,
 manager_user_id uuid REFERENCES app_user, annual_volume planned_units NOT NULL,
 seasonality_bps jsonb NOT NULL CHECK(valid_seasonality(seasonality_bps)),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','issued')), current_revision_id uuid,
 created_by uuid NOT NULL REFERENCES app_user, updated_by uuid NOT NULL REFERENCES app_user,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 UNIQUE(year_id,company_id,segment_id,branch_id),
 FOREIGN KEY(company_id,segment_id) REFERENCES company_segment, FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id)
);
CREATE TABLE branch_target_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), target_id uuid NOT NULL REFERENCES branch_target,
 revision integer NOT NULL CHECK(revision>0), manager_user_id uuid NOT NULL REFERENCES app_user,
 annual_volume planned_units NOT NULL, seasonality_bps jsonb NOT NULL CHECK(valid_seasonality(seasonality_bps)),
 estimated_value_lyd lyd, price_basis jsonb NOT NULL DEFAULT '{}'::jsonb,
 issued_by uuid NOT NULL REFERENCES app_user, issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(target_id,revision), UNIQUE(id,target_id)
);
ALTER TABLE branch_target ADD CONSTRAINT branch_target_current_revision_fk FOREIGN KEY(current_revision_id,id) REFERENCES branch_target_revision(id,target_id);
ALTER TABLE plan ADD COLUMN branch_target_revision_id uuid REFERENCES branch_target_revision;
ALTER TABLE plan_revision ADD COLUMN branch_target_revision_id uuid REFERENCES branch_target_revision;
CREATE INDEX plan_branch_target ON plan(branch_target_revision_id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON branch_target_revision FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE FUNCTION enforce_plan_branch_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.branch_target_revision_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM branch_target_revision r JOIN branch_target t ON t.id=r.target_id
  WHERE r.id=NEW.branch_target_revision_id AND r.manager_user_id=NEW.originating_manager_id
   AND t.year_id=NEW.year_id AND t.company_id=NEW.company_id AND t.segment_id=NEW.segment_id AND t.branch_id=NEW.branch_id
 ) THEN RAISE EXCEPTION 'The branch target does not match this plan scope and Manager'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_branch_target_scope BEFORE INSERT OR UPDATE OF branch_target_revision_id,year_id,company_id,segment_id,branch_id,originating_manager_id ON plan FOR EACH ROW EXECUTE FUNCTION enforce_plan_branch_target();
COMMIT;
