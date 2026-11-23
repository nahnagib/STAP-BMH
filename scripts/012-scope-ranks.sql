-- Step 5: one definition of "who leads, manages and directs a team on a date", used by the target view and
-- by the permission checks, and ranks the owner assumed rather than recorded (shown as such in the prognosis).
SET search_path TO stap,public;
ALTER TABLE employee_rank ADD COLUMN assumed boolean NOT NULL DEFAULT false;

CREATE FUNCTION team_leader_on(team text,d date) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT employee_key FROM stap.team_leader WHERE team_key=team AND d BETWEEN valid_from AND valid_to $$;
-- A region-specific rule wins over an any-region rule for the same company and segment.
CREATE FUNCTION team_manager_on(team text,d date) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT m.employee_key FROM stap.sales_team t JOIN stap.manager_scope_rule m ON m.company_id=t.company_id AND m.segment_id=t.segment_id
  AND (m.region=t.region OR m.region IS NULL) AND d BETWEEN m.valid_from AND m.valid_to
 WHERE t.key=team ORDER BY (m.region IS NULL) LIMIT 1 $$;
CREATE FUNCTION team_director_on(team text,d date) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT ds.employee_key FROM stap.sales_team t JOIN stap.director_scope ds ON ds.segment_id=t.segment_id AND d BETWEEN ds.valid_from AND ds.valid_to WHERE t.key=team $$;

CREATE OR REPLACE VIEW target_line_view AS
SELECT l.*, make_date(l.year,l.month,1) month_start, s.team_key, t.name team_name, t.display_name team_display,
 t.company_id, c.name company_name, t.segment_id, g.code segment_code, t.region, t.city,
 e.name employee_name, r.rank employee_rank,
 team_leader_on(s.team_key,make_date(l.year,l.month,1)) team_leader_key,
 team_manager_on(s.team_key,make_date(l.year,l.month,1)) sales_manager_key,
 team_director_on(s.team_key,make_date(l.year,l.month,1)) director_key,
 CASE WHEN l.volume>0 THEN round(l.revenue/l.volume,6) END asp,
 r.assumed employee_rank_assumed
FROM target_line l JOIN seat s ON s.key=l.seat_key JOIN sales_team t ON t.key=s.team_key
JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id LEFT JOIN employee e ON e.key=l.employee_key
LEFT JOIN employee_rank r ON r.employee_key=l.employee_key AND make_date(l.year,l.month,1) BETWEEN r.valid_from AND r.valid_to;
