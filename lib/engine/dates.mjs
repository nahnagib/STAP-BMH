// Calendar-day helpers on ISO dates (YYYY-MM-DD), UTC only, no time zones (D-02: calendar days everywhere).
const P=s=>{const [y,m,d]=String(s).slice(0,10).split('-').map(Number);return {y,m,d};};
export const iso=(y,m,d)=>`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
export const daysInMonth=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const ms=s=>{const {y,m,d}=P(s);return Date.UTC(y,m-1,d);};
export const dayNumber=s=>Math.round(ms(s)/86400000);
export const fromDayNumber=n=>new Date(n*86400000).toISOString().slice(0,10);
export const addDays=(s,n)=>fromDayNumber(dayNumber(s)+n);
// Calendar months added, clamped to the month's last day (e.g. Jan 31 + 1 month = Feb 28/29).
export function addMonths(s,n){const {y,m,d}=P(s),t=y*12+(m-1)+n,ny=Math.floor(t/12),nm=t%12+1;return iso(ny,nm,Math.min(d,daysInMonth(ny,nm)));}
// Days from a to b inclusive (0 if b < a).
export const daysInclusive=(a,b)=>Math.max(0,dayNumber(b)-dayNumber(a)+1);
export const ymOf=s=>{const {y,m}=P(s);return {y,m};};
export const monthStart=(y,m)=>iso(y,m,1);
export const monthEnd=(y,m)=>iso(y,m,daysInMonth(y,m));
export const maxDate=(a,b)=>a>b?a:b;
export const minDate=(a,b)=>a<b?a:b;
// Overlap in days between [a1,a2] and [b1,b2] (inclusive).
export const overlapDays=(a1,a2,b1,b2)=>daysInclusive(maxDate(a1,b1),minDate(a2,b2));
export const yearDays=y=>daysInclusive(iso(y,1,1),iso(y,12,31));
