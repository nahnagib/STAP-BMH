-- Send one segment or both to the CCO. Each send is a package with its own stage in CCO → CFO → CEO; its
-- segments are 'sent' (locked) until the CEO approves them ('final') or a C-level rejection unlocks them.
SET search_path TO stap,public;
ALTER TABLE plan_node DROP CONSTRAINT plan_node_status_check;
ALTER TABLE plan_node ADD CONSTRAINT plan_node_status_check CHECK (status IN ('not_started','draft','submitted','approved','rejected','sent','final'));
CREATE TABLE plan_package (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES plan ON DELETE CASCADE,
 segments text[] NOT NULL CHECK (cardinality(segments)>0),          -- segment codes still in the package
 sent_segments text[] NOT NULL,                                     -- what the Admin sent
 stage text NOT NULL CHECK (stage IN ('CCO','CFO','CEO','approved','rejected')),
 sent_by uuid REFERENCES app_user, sent_by_name text NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(),
 checks jsonb NOT NULL DEFAULT '[]'::jsonb, closed_at timestamptz,
 row_version bigint NOT NULL DEFAULT 1);
CREATE INDEX plan_package_plan ON plan_package(plan_id,sent_at);
ALTER TABLE plan_decision ADD COLUMN package_id uuid REFERENCES plan_package;
-- The Group split (B2B + B2C = Group target) must pass on every send, so a sent segment's number cannot change
-- later. A setting so it can be relaxed.
INSERT INTO planning_rule VALUES ('require_group_split','true'::jsonb,1) ON CONFLICT (key) DO NOTHING;
