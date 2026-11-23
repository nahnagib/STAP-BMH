-- Step 6: the 2027 cascade. A node's split is drafted in plan_node.draft and only becomes its children's
-- assignment when the splitter releases it, so the level below never sees half-finished numbers.
SET search_path TO stap,public;
ALTER TABLE plan_node ADD COLUMN name text NOT NULL DEFAULT '';
ALTER TABLE plan_node ADD COLUMN draft jsonb NOT NULL DEFAULT '{}'::jsonb;   -- {childKey: [12 LYD strings]}
ALTER TABLE plan_node ADD COLUMN released_at timestamptz;
CREATE INDEX plan_node_parent ON plan_node(parent_id);
ALTER TABLE plan ADD COLUMN name text NOT NULL DEFAULT '';
ALTER TABLE plan_decision ADD COLUMN stage text;
ALTER TABLE plan_decision DROP CONSTRAINT plan_decision_decision_check;
ALTER TABLE plan_decision ADD CONSTRAINT plan_decision_decision_check CHECK (decision IN ('release','submit','approve','reject','reopen','admin_check','auto_approve'));
