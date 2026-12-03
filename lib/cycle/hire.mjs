// A planned hire's months with a target (§7, D-01), one place for every caller: joining (start) date + probation months
// from the person (else the cycle setting) → end of probation → first full month after it, within the plan period.
// VOLUME_PLAN Part 5 (D-125): an end of probation overridden by the Admin / director is used instead of the calculated one.
import {effectiveMonths,periodOf} from '../engine/forecast.mjs';
const iso=d=>d?String(d instanceof Date?d.toISOString():d).slice(0,10):null;
export function hireMonths(c,m){
 return effectiveMonths(iso(m.expected_joining_date),m.probation_months??c.config.probationMonths,c.config.effectiveMonthsPolicy,c.planning_year,periodOf(c),iso(m.probation_end_date));
}
