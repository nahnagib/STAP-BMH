-- Forecast and Prognosis reference columns in the 2027 split tables. A vacant 2027 seat has a planned hire month
-- (unset = January) and a planned rank; every coefficient of the two models is a Planning rules setting.
SET search_path TO stap,public;
CREATE TABLE plan_seat (
 plan_id uuid NOT NULL REFERENCES plan ON DELETE CASCADE,
 seat_key text NOT NULL REFERENCES seat,
 hire_month integer CHECK (hire_month BETWEEN 1 AND 12),
 planned_rank text CHECK (planned_rank IN ('Junior','Mid','Senior','Lead')),
 updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY (plan_id,seat_key));
INSERT INTO planning_rule VALUES ('projection_rules',$${
 "seatGrowthWeight":0.5,"growthMin":-0.15,"growthMax":0.25,"minMonths2025":6,
 "outliersOn":true,"outlierMultiple":3,
 "seniorityIndex":{"Junior":0.7,"Mid":1,"Senior":1.25,"Lead":1.4},"indexFromData":false,"indexMinPeople":5,
 "productivityBasis":{"B2B":"segment","B2C":"team"},
 "ramp1Months":3,"ramp1":0.4,"ramp2Months":3,"ramp2":0.7,
 "blendForecast":0.6,"blendPrognosis":0.4}$$::jsonb,1) ON CONFLICT (key) DO NOTHING;
