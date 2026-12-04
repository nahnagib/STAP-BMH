// Planning-cycle configuration (CLAUDE.md rule 10): every date, window, weight, tolerance and policy lives here,
// stored on planning_cycle.config and versioned in cycle_config_version. Decimals are kept as strings.
import {fail} from '../errors.mjs';
import {D,fixed} from '../engine/decimal.mjs';

export const DEFAULT_CONFIG=Object.freeze({
 currency:'LYD',                                // D-13
 moneyDecimals:2, volumeDecimals:2,            // display / minor unit (D-11); storage is numeric(24,6)
 lookbackDays:90,                               // 60 or 90 calendar days (§11)
 probationMonths:3,                             // §7
 effectiveMonthsPolicy:'DATE_BASED_FULL_MONTHS',// D-01 (alternative: SPEC_FORMULA)
 gradeWeights:{Junior:'0.25',Mid:'1.00',Senior:'1.35'},   // Lead → Senior unless set (D-17); business values (D-111), no longer feed the prognosis
 forecastMethod:'TOP_DOWN_TREND_2027',          // D-105…D-111; CATEGORY_ABC = §11/§12 (CAGR / CMGR / new-hire share) for older cycles
 aspUplift:'0.10',                              // D-111: ASP 2027 = person ASP 2026 × (1 + this)
 closedDecember:'PROJECTED',                    // D-110: PROJECTED = avg(Dec Y−3, Dec Y−2); ACTUAL once real December is loaded
 teamLeaderWeight:{enabled:false,weight:null},  // D-08
 tolerance:{value:'0.01',volume:'1',absorb:'1',absorbVolume:'1'},   // D-10; SPLIT_FIXES Part 3 (D-137): a segment is balanced when |left| ≤ `volume` units (default 1); D-75: a leftover up to `absorb` (currency) is put on the largest row; D-119: the plan is in volume — Σ volume = assigned within `volume` (units), a leftover up to `absorbVolume` units goes to the largest row
 growth:{floor:null,cap:null,reviewAnnual:'0.50',reviewMonthly:'0.10'},   // D-07
 varianceJustificationPct:'15',
 planWarning:{abovePct:'50',belowPct:'30',volumeRatio:'10'},   // D-71: amber, never blocking — plan vs forecast/Closed, volume that looks like a value
 referenceYears:[2024,2025],                    // seasonality and baselines (§10)
 dataLoadedThrough:null,                        // D-23: null = last day of the latest loaded month
 minValidMonthsCmgr:3,                          // §12.2
 allowDualExecutiveRoles:false,                 // D-12
 approvalChain:['CCO'],                         // D-141: executive approval after the Admin, in order; the last one finalises (['CCO','CFO','CEO'] brings CFO and CEO back)
 autoApproveActingRoles:false,                   // D-140: a plan submitted in an acting role is approved by the same person at once (false = D-103: with their own request)
 salespersonCanViewForecast:false,              // D-37
 seasonalityTolerance:'0.00',                   // D-101: a row's own seasonality adds up to 100.00 % ± this (percentage points)
 reminderCooldownHours:24,                      // D-85: one "Send reminder" per person and step within this many hours
});
const POLICIES=['DATE_BASED_FULL_MONTHS','SPEC_FORMULA'];
export const FORECAST_METHODS=['TOP_DOWN_TREND_2027','CATEGORY_ABC'];
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'));
const dec=(v,what,{positive=false,nullable=false}={})=>{
 if(v===null||v===undefined||v===''){if(nullable)return null;fail(`${what} is required.`);}
 let d;try{d=D(v);}catch{fail(`${what} must be a number.`);}
 if(d<0n||(positive&&d===0n))fail(`${what} must be ${positive?'greater than 0':'0 or more'}.`);
 return String(v);
};
// Merge overrides into the defaults and validate everything. Returns a new plain object.
export function validateConfig(input={},base=DEFAULT_CONFIG){
 const c=JSON.parse(JSON.stringify({reminderCooldownHours:DEFAULT_CONFIG.reminderCooldownHours,...base,...input,gradeWeights:{...base.gradeWeights,...(input.gradeWeights||{})},
  tolerance:{...base.tolerance,...(input.tolerance||{})},growth:{...base.growth,...(input.growth||{})},planWarning:{...DEFAULT_CONFIG.planWarning,...(base.planWarning||{}),...(input.planWarning||{})},teamLeaderWeight:{...base.teamLeaderWeight,...(input.teamLeaderWeight||{})}}));
 if(!/^[A-Z]{3}$/.test(c.currency))fail('Currency must be a 3-letter ISO code.');
 for(const k of ['moneyDecimals','volumeDecimals'])if(!Number.isInteger(c[k])||c[k]<0||c[k]>6)fail(`${k} must be 0–6.`);
 if(![60,90].includes(c.lookbackDays))fail('The lookback window is 60 or 90 calendar days.');
 if(!Number.isInteger(c.probationMonths)||c.probationMonths<0||c.probationMonths>12)fail('Probation is 0–12 months.');
 if(!POLICIES.includes(c.effectiveMonthsPolicy))fail(`Effective-months policy must be one of ${POLICIES.join(', ')}.`);
 for(const g of ['Junior','Mid','Senior'])c.gradeWeights[g]=dec(c.gradeWeights[g],`Grade weight ${g}`);
 if(c.gradeWeights.Lead!==undefined&&c.gradeWeights.Lead!==null)c.gradeWeights.Lead=dec(c.gradeWeights.Lead,'Grade weight Lead');
 if(c.teamLeaderWeight.enabled)c.teamLeaderWeight.weight=dec(c.teamLeaderWeight.weight,'Manager weight');
 c.tolerance.value=dec(c.tolerance.value,'Value tolerance');c.tolerance.absorb=dec(c.tolerance.absorb??DEFAULT_CONFIG.tolerance.absorb,'Rounding leftover limit');c.tolerance.volume=dec(c.tolerance.volume,'Volume tolerance');c.tolerance.absorbVolume=dec(c.tolerance.absorbVolume??DEFAULT_CONFIG.tolerance.absorbVolume,'Volume rounding leftover limit');
 for(const k of ['floor','cap'])c.growth[k]=c.growth[k]===null||c.growth[k]===''||c.growth[k]===undefined?null:String(c.growth[k]);
 if(c.growth.floor!==null)D(c.growth.floor);if(c.growth.cap!==null)D(c.growth.cap);
 c.growth.reviewAnnual=dec(c.growth.reviewAnnual,'Annual growth review threshold',{positive:true});
 c.growth.reviewMonthly=dec(c.growth.reviewMonthly,'Monthly growth review threshold',{positive:true});
 c.varianceJustificationPct=dec(c.varianceJustificationPct,'Variance justification threshold');
 c.planWarning.abovePct=dec(c.planWarning.abovePct,'Plan warning above forecast %',{positive:true});c.planWarning.belowPct=dec(c.planWarning.belowPct,'Plan warning below forecast %',{positive:true});
 c.planWarning.volumeRatio=dec(c.planWarning.volumeRatio,'Volume warning ratio',{positive:true});
 c.seasonalityTolerance=dec(c.seasonalityTolerance??DEFAULT_CONFIG.seasonalityTolerance,'Seasonality tolerance');
 delete c.farReasonRequired;   // D-98: the far-from-forecast reason is optional again (D-88's switch removed; stored copies ignored)
 delete c.referenceGrowthPct;   // VOLUME_PLAN Part 2b: the matrix suggestion is the prognosis (stored copies ignored)
 if(!Array.isArray(c.referenceYears)||!c.referenceYears.length||c.referenceYears.some(y=>!Number.isInteger(y)))fail('Reference years must be a list of years.');
 if(c.dataLoadedThrough!==null&&!isDate(c.dataLoadedThrough))fail('Data loaded through must be a date (YYYY-MM-DD).');
 if(!Number.isInteger(c.minValidMonthsCmgr)||c.minValidMonthsCmgr<2)fail('Minimum valid months for CMGR must be 2 or more.');
 if(!Number.isInteger(c.reminderCooldownHours)||c.reminderCooldownHours<0)fail('Reminder pause must be a whole number of hours (0 or more).');
 c.forecastMethod=c.forecastMethod??DEFAULT_CONFIG.forecastMethod;
 if(!FORECAST_METHODS.includes(c.forecastMethod))fail(`Forecast method must be one of ${FORECAST_METHODS.join(', ')}.`);
 c.aspUplift=dec(c.aspUplift??DEFAULT_CONFIG.aspUplift,'ASP uplift');
 c.closedDecember=c.closedDecember??DEFAULT_CONFIG.closedDecember;
 if(!['PROJECTED','ACTUAL'].includes(c.closedDecember))fail('Closed December must be PROJECTED or ACTUAL.');
 c.approvalChain=c.approvalChain??[...DEFAULT_CONFIG.approvalChain];
 if(!Array.isArray(c.approvalChain)||!c.approvalChain.length||c.approvalChain.some(x=>!['CCO','CFO','CEO'].includes(x))||new Set(c.approvalChain).size!==c.approvalChain.length
  ||c.approvalChain.some((x,i)=>i&&['CCO','CFO','CEO'].indexOf(x)<['CCO','CFO','CEO'].indexOf(c.approvalChain[i-1])))fail('The approval chain is CCO, CFO, CEO (in that order), at least one.');
 c.autoApproveActingRoles=c.autoApproveActingRoles??DEFAULT_CONFIG.autoApproveActingRoles;
 if(typeof c.autoApproveActingRoles!=='boolean')fail('Auto-approval of acting roles is on or off.');
 c.allowDualExecutiveRoles=!!c.allowDualExecutiveRoles;c.salespersonCanViewForecast=!!c.salespersonCanViewForecast;
 return c;
}
// The suggested configuration (labelled "Suggested" in Admin setup; nothing changes until the Admin saves). The
// justification threshold suggestion is the value currently configured. Returns {field: value} with the cutoff.
// VOLUME_PLAN Part 2a: no grade weights (D-17: the prognosis does not use grades), no lookback window (replaced by
// D-16) and no reference growth % (the matrix suggestion is the prognosis); cutoff 30 Nov of the closed year (D-20);
// ASP uplift (D-21) and the volume tolerance in units (D-119).
export function suggestedConfig(planningYear,current){
 return {historicalCutoffDate:`${planningYear-1}-11-30`,probationMonths:3,effectiveMonthsPolicy:'DATE_BASED_FULL_MONTHS',
  tolerance:'0.01',volumeTolerance:'1',aspUpliftPct:'10',currency:'LYD',referenceYears:[planningYear-3,planningYear-2],
  varianceJustificationPct:current?.varianceJustificationPct??DEFAULT_CONFIG.varianceJustificationPct};
}
const sameDec=(a,b)=>{try{return D(String(a))===D(String(b));}catch{return String(a)===String(b);}};
// Which suggested fields a configuration (and cutoff) matches, and which it changes.
export function compareToSuggested(s,cfg,cutoff){
 const cur={historicalCutoffDate:cutoff,probationMonths:cfg.probationMonths,effectiveMonthsPolicy:cfg.effectiveMonthsPolicy,tolerance:cfg.tolerance.value,volumeTolerance:cfg.tolerance.volume,
  aspUpliftPct:aspUpliftPctOf(cfg),currency:cfg.currency,referenceYears:JSON.stringify(cfg.referenceYears),varianceJustificationPct:cfg.varianceJustificationPct};
 const sug={...s,referenceYears:JSON.stringify(s.referenceYears)};
 const accepted=[],changed=[];
 for(const k of Object.keys(cur)){const eq=['probationMonths','effectiveMonthsPolicy','currency','referenceYears','historicalCutoffDate'].includes(k)?String(cur[k])===String(sug[k]):sameDec(cur[k],sug[k]);(eq?accepted:changed).push(k);}
 return {accepted,changed,current:cur,suggested:sug};
}
// Plan warning thresholds of a cycle; cycles saved before D-71 use the defaults.
export const planWarningOf=config=>({...DEFAULT_CONFIG.planWarning,...(config?.planWarning||{})});
// D-75: the rounding leftover limit; cycles saved earlier use the default.
export const reminderCooldownOf=config=>config?.reminderCooldownHours??DEFAULT_CONFIG.reminderCooldownHours;
// D-101: a row's own seasonality must add up to 100.00 % within this tolerance (percentage points)
export const seasonToleranceOf=config=>String(config?.seasonalityTolerance??DEFAULT_CONFIG.seasonalityTolerance);
export const absorbLimitOf=config=>String(config?.tolerance?.absorb??DEFAULT_CONFIG.tolerance.absorb);
// D-119: the volume check (units) and the volume rounding leftover put on the largest row (units).
export const volumeToleranceOf=config=>String(config?.tolerance?.volume??DEFAULT_CONFIG.tolerance.volume);
export const absorbVolumeOf=config=>String(config?.tolerance?.absorbVolume??DEFAULT_CONFIG.tolerance.absorbVolume);
export const gradeWeight=(config,grade)=>{const w=config.gradeWeights;if(!grade)return null;return D(w[grade]??(grade==='Lead'?w.Senior:null));};
export {isDate};
// D-105…D-111: a cycle's forecast method, ASP uplift and December rule (cycles saved earlier use the defaults).
export const forecastMethodOf=config=>config?.forecastMethod??DEFAULT_CONFIG.forecastMethod;
export const aspUpliftOf=config=>String(config?.aspUplift??DEFAULT_CONFIG.aspUplift);
// The uplift as a percentage for the settings screen (0.10 → '10'), exact decimals.
export const aspUpliftPctOf=config=>{const s=fixed(D(aspUpliftOf(config))*100n,4);return s.replace(/\.?0+$/,'')||'0';};
export const closedDecemberOf=config=>config?.closedDecember??DEFAULT_CONFIG.closedDecember;
// D-140: a plan submitted in an acting role is auto-approved by the same person (cycles saved earlier: on).
export const autoApproveActingOf=config=>config?.autoApproveActingRoles??DEFAULT_CONFIG.autoApproveActingRoles;
