// Planning-cycle configuration (CLAUDE.md rule 10): every date, window, weight, tolerance and policy lives here,
// stored on planning_cycle.config and versioned in cycle_config_version. Decimals are kept as strings.
import {fail} from '../errors.mjs';
import {D} from '../engine/decimal.mjs';

export const DEFAULT_CONFIG=Object.freeze({
 currency:'LYD',                                // D-13
 moneyDecimals:2, volumeDecimals:2,            // display / minor unit (D-11); storage is numeric(24,6)
 lookbackDays:90,                               // 60 or 90 calendar days (§11)
 probationMonths:3,                             // §7
 effectiveMonthsPolicy:'DATE_BASED_FULL_MONTHS',// D-01 (alternative: SPEC_FORMULA)
 gradeWeights:{Junior:'0.75',Mid:'1.00',Senior:'1.25'},   // Lead → Senior unless set (D-17)
 teamLeaderWeight:{enabled:false,weight:null},  // D-08
 tolerance:{value:'0.01',volume:'0'},           // D-10
 growth:{floor:null,cap:null,reviewAnnual:'0.50',reviewMonthly:'0.10'},   // D-07
 varianceJustificationPct:'15',                 // |plan − forecast| / forecast above this needs a written justification (§16)
 referenceYears:[2024,2025],                    // seasonality and baselines (§10)
 dataLoadedThrough:null,                        // D-23: null = last day of the latest loaded month
 minValidMonthsCmgr:3,                          // §12.2
 allowDualExecutiveRoles:false,                 // D-12
 salespersonCanViewForecast:false,              // D-37
});
const POLICIES=['DATE_BASED_FULL_MONTHS','SPEC_FORMULA'];
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'));
const dec=(v,what,{positive=false,nullable=false}={})=>{
 if(v===null||v===undefined||v===''){if(nullable)return null;fail(`${what} is required.`);}
 let d;try{d=D(v);}catch{fail(`${what} must be a number.`);}
 if(d<0n||(positive&&d===0n))fail(`${what} must be ${positive?'greater than 0':'0 or more'}.`);
 return String(v);
};
// Merge overrides into the defaults and validate everything. Returns a new plain object.
export function validateConfig(input={},base=DEFAULT_CONFIG){
 const c=JSON.parse(JSON.stringify({...base,...input,gradeWeights:{...base.gradeWeights,...(input.gradeWeights||{})},
  tolerance:{...base.tolerance,...(input.tolerance||{})},growth:{...base.growth,...(input.growth||{})},teamLeaderWeight:{...base.teamLeaderWeight,...(input.teamLeaderWeight||{})}}));
 if(!/^[A-Z]{3}$/.test(c.currency))fail('Currency must be a 3-letter ISO code.');
 for(const k of ['moneyDecimals','volumeDecimals'])if(!Number.isInteger(c[k])||c[k]<0||c[k]>6)fail(`${k} must be 0–6.`);
 if(![60,90].includes(c.lookbackDays))fail('The lookback window is 60 or 90 calendar days.');
 if(!Number.isInteger(c.probationMonths)||c.probationMonths<0||c.probationMonths>12)fail('Probation is 0–12 months.');
 if(!POLICIES.includes(c.effectiveMonthsPolicy))fail(`Effective-months policy must be one of ${POLICIES.join(', ')}.`);
 for(const g of ['Junior','Mid','Senior'])c.gradeWeights[g]=dec(c.gradeWeights[g],`Grade weight ${g}`);
 if(c.gradeWeights.Lead!==undefined&&c.gradeWeights.Lead!==null)c.gradeWeights.Lead=dec(c.gradeWeights.Lead,'Grade weight Lead');
 if(c.teamLeaderWeight.enabled)c.teamLeaderWeight.weight=dec(c.teamLeaderWeight.weight,'Team Leader weight');
 c.tolerance.value=dec(c.tolerance.value,'Value tolerance');c.tolerance.volume=dec(c.tolerance.volume,'Volume tolerance');
 for(const k of ['floor','cap'])c.growth[k]=c.growth[k]===null||c.growth[k]===''||c.growth[k]===undefined?null:String(c.growth[k]);
 if(c.growth.floor!==null)D(c.growth.floor);if(c.growth.cap!==null)D(c.growth.cap);
 c.growth.reviewAnnual=dec(c.growth.reviewAnnual,'Annual growth review threshold',{positive:true});
 c.growth.reviewMonthly=dec(c.growth.reviewMonthly,'Monthly growth review threshold',{positive:true});
 c.varianceJustificationPct=dec(c.varianceJustificationPct,'Variance justification threshold');
 if(!Array.isArray(c.referenceYears)||!c.referenceYears.length||c.referenceYears.some(y=>!Number.isInteger(y)))fail('Reference years must be a list of years.');
 if(c.dataLoadedThrough!==null&&!isDate(c.dataLoadedThrough))fail('Data loaded through must be a date (YYYY-MM-DD).');
 if(!Number.isInteger(c.minValidMonthsCmgr)||c.minValidMonthsCmgr<2)fail('Minimum valid months for CMGR must be 2 or more.');
 c.allowDualExecutiveRoles=!!c.allowDualExecutiveRoles;c.salespersonCanViewForecast=!!c.salespersonCanViewForecast;
 return c;
}
export const gradeWeight=(config,grade)=>{const w=config.gradeWeights;if(!grade)return null;return D(w[grade]??(grade==='Lead'?w.Senior:null));};
export {isDate};
