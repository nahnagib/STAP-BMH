// Calculation engine (§8): Value / Volume / ASP, weighted aggregation, units of measure. Pure; decimals from
// lib/engine/decimal.mjs; null = missing (N/A).
import {D,div,mul,add,sum,cmp,round,ONE} from './decimal.mjs';

export class CalcError extends Error{constructor(code,message){super(message);this.code=code;}}
const dec=v=>v===null||v===undefined||v===''?null:typeof v==='bigint'?v:D(v);

// Resolve a Value / Volume / ASP triple from the user's input. Tracks which fields were typed and which derived.
// Accepted inputs: VALUE (value only), VALUE_ASP (value + asp → volume), VALUE_VOLUME (value + volume → asp).
// Rejects negative targets, ASP ≤ 0, and conflicting inputs; never guesses (§8.1).
export function resolveTriple({value,volume,asp},{tolerance=D('0.000001')}={}){
 const v=dec(value),q=dec(volume),a=dec(asp);
 if(v===null)throw new CalcError('VALUE_REQUIRED','Enter a value.');
 if(v<0n)throw new CalcError('NEGATIVE','A target cannot be negative.');
 if(q!==null&&q<0n)throw new CalcError('NEGATIVE','A volume cannot be negative.');
 if(a!==null&&a<=0n)throw new CalcError('ASP_NOT_POSITIVE','ASP must be greater than 0.');
 if(a!==null&&q!==null){   // all three: they must agree
  const expected=mul(q,a);const diff=expected>v?expected-v:v-expected;
  if(cmp(diff,mul(tolerance,v>0n?v:D('1')))>0&&cmp(diff,D('0.01'))>0)throw new CalcError('CONFLICT','Value, volume and ASP do not agree. Give two of them.');
  return {value:v,volume:q,asp:a,mode:'VALUE_ASP',typed:['value','volume','asp'],derived:[]};
 }
 if(a!==null)return {value:v,volume:div(v,a),asp:a,mode:'VALUE_ASP',typed:['value','asp'],derived:['volume']};
 if(q!==null){
  if(q===0n&&v>0n)throw new CalcError('CONFLICT','A value with zero volume has no ASP. Enter a volume above 0, or an ASP.');
  return {value:v,volume:q,asp:div(v,q),mode:'VALUE_VOLUME',typed:['value','volume'],derived:['asp']};
 }
 return {value:v,volume:null,asp:null,mode:'VALUE',typed:['value'],derived:[]};
}
export const volumeOf=(value,asp)=>div(dec(value),dec(asp));
export const valueOf=(volume,asp)=>mul(dec(volume),dec(asp));
export const aspOf=(value,volume)=>div(dec(value),dec(volume));   // zero / missing volume → N/A

// Aggregate child rows {value, volume, unit} (§8.2, §8.3). Value always sums (missing values make the total
// missing). Volumes sum only within one unit; ASP is weighted (Σ value / Σ volume) per unit, and the consolidated
// volume and ASP are N/A when the rows use more than one unit. Never averages child ASPs (invariant 9).
// A row may give aspValue (< value when part of its value has no known volume, D-51): ASP = Σ aspValue / Σ volume.
export function aggregate(rows,{skipMissing=false}={}){
 const value=sum(rows.map(r=>dec(r.value)),{skipMissing});
 const byUnit=new Map();
 for(const r of rows){
  const u=r.unit||'UNIT';if(!byUnit.has(u))byUnit.set(u,{unit:u,value:D('0'),aspValue:D('0'),volume:D('0'),volumeMissing:false,count:0});
  const b=byUnit.get(u);b.value=add(b.value,dec(r.value)??(skipMissing?D('0'):null));b.aspValue=add(b.aspValue,dec(r.aspValue)??dec(r.value)??(skipMissing?D('0'):null));b.count++;
  const q=dec(r.volume);if(q===null)b.volumeMissing=true;else b.volume=add(b.volume,q);
 }
 const units=[...byUnit.values()].map(b=>({unit:b.unit,value:b.value,volume:b.volumeMissing?null:b.volume,asp:b.volumeMissing?null:aspOf(b.aspValue,b.volume),count:b.count}));
 const single=units.length===1?units[0]:null;
 return {value,volume:single?single.volume:null,asp:single?single.asp:null,unit:single?.unit??null,mixedUnits:units.length>1,byUnit:units};
}
// Suggested reference target for a company-channel cell (test readiness, task 3): Value = Closed × (1 + growth %),
// rounded to the currency minor unit; ASP = the cell's Closed ASP (Σ value with known volume ÷ Σ volume, D-51);
// Volume = Value ÷ ASP. N/A when there is no Closed value or no ASP.
export function suggestReference({value,volume,aspValue},growthPct,{moneyDecimals=2}={}){
 const v=dec(value),g=dec(growthPct);
 if(v===null||g===null)return {value:null,asp:null,volume:null,reason:v===null?'NO_CLOSED':'NO_GROWTH'};
 const sv=round(mul(v,add(ONE,div(g,D('100')))),moneyDecimals);
 const asp=aspOf(aspValue??value,volume);
 return {value:sv,asp,volume:asp===null||asp<=0n?null:div(sv,asp),reason:asp===null?'NO_ASP':null};
}
// Variance of a plan against a reference (§16): absolute, % of reference (N/A when the reference is 0 or missing).
export function variance(plan,reference){
 const p=dec(plan),r=dec(reference);
 const abs=p===null||r===null?null:p-r;
 return {abs,pct:abs===null||r===0n?null:mul(div(abs,r),D('100'))};
}
// A planned row from what the user typed (D-71): a value, or a volume at the scope's ASP. The value is kept at the
// money precision and the volume follows from it, so a typed volume may differ from the stored one in the last
// decimals. Returns null when nothing is typed; a volume without an ASP cannot be planned.
export function planFromInput({value=null,volume=null},asp,{moneyDecimals=2}={}){
 const a=dec(asp),typedVolume=(value===null||value===undefined||value==='')&&volume!==null&&volume!==undefined&&volume!=='';
 if(!typedVolume&&(value===null||value===undefined||value===''))return null;
 if(typedVolume&&a===null)throw new CalcError('ASP_REQUIRED','A volume needs an ASP. Enter a value instead.');
 const q=typedVolume?dec(volume):null;if(q!==null&&q<0n)throw new CalcError('NEGATIVE','A volume cannot be negative.');
 const v=round(typedVolume?mul(q,a):dec(value),moneyDecimals);
 return {value:v,volume:a===null?null:div(v,a),asp:a,typed:typedVolume?'volume':'value'};
}
// D-119: the plan is made in VOLUME. A row's target volume (kept at the volume precision) is priced at the row's
// ASP 2027: Value = Volume × ASP at the money precision. A legacy value input is turned into volume at the same ASP
// first (Volume = Value ÷ ASP). Returns null when nothing is typed; a plan without an ASP cannot be priced.
// The ASP is locked (a different typed ASP is refused) and a value typed with a volume must agree with it (§8.1).
export function planFromVolume({volume=null,value=null,asp:typedAsp=null},asp,{moneyDecimals=2,volumeDecimals=2}={}){
 const blank=x=>x===null||x===undefined||x==='';
 if(blank(volume)&&blank(value))return null;
 const a=dec(asp);if(a===null)throw new CalcError('ASP_REQUIRED','This row has no ASP 2027: its volume cannot be priced.');
 if(a<=0n)throw new CalcError('ASP_NOT_POSITIVE','ASP must be greater than 0.');
 if(!blank(typedAsp)){const t=dec(typedAsp),d=t>a?t-a:a-t;if(cmp(d,D('0.000001'))>0)throw new CalcError('ASP_LOCKED','ASP 2027 is locked: the plan is priced at the ASP 2027 of the row.');}
 const typed=blank(volume)?'value':'volume',raw=typed==='volume'?dec(volume):div(dec(value),a);
 if(raw<0n||(!blank(value)&&dec(value)<0n))throw new CalcError('NEGATIVE',typed==='volume'?'A volume cannot be negative.':'A target cannot be negative.');
 const q=round(raw,volumeDecimals),v=round(mul(q,a),moneyDecimals);
 if(typed==='volume'&&!blank(value)){const x=dec(value),d=x>v?x-v:v-x;if(cmp(d,D('0.01'))>0)throw new CalcError('CONFLICT','Value, volume and ASP do not agree: type the volume only (the value is calculated).');}
 return {volume:q,value:v,asp:a,typed};
}
// Sanity warnings on a planned row (D-71): never blocking. ABOVE / BELOW the forecast (else Closed) by more than the
// configured %, and a typed volume that looks like a value (≥ ratio × the last known volume).
export function planWarnings({value,volume=null,typed='value',forecast=null,closed=null,lastVolume=null},{abovePct='50',belowPct='30',volumeRatio='10'}={}){
 const out=[],v=dec(value);if(v===null)return out;
 const f=dec(forecast),c=dec(closed),base=f!==null&&f>0n?f:c!==null&&c>0n?c:null,basis=base===null?null:base===f?'FORECAST':'CLOSED';
 if(base!==null){const p=variance(v,base).pct;
  if(cmp(p,D(abovePct))>0)out.push({code:'ABOVE',pct:p,basis,base});
  else if(cmp(p,-D(belowPct))<0)out.push({code:'BELOW',pct:p,basis,base});}
 const q=dec(volume),lq=dec(lastVolume);
 if(typed==='volume'&&q!==null&&lq!==null&&lq>0n){const r=div(q,lq);if(cmp(r,D(volumeRatio))>=0)out.push({code:'VOLUME_LOOKS_LIKE_VALUE',ratio:r,lastVolume:lq});}
 return out;
}
