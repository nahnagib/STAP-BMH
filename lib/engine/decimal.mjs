// Exact decimal arithmetic for every authoritative calculation (CLAUDE.md rule 2, DECISIONS.md D-28).
// A decimal is a BigInt scaled by 10^18. `null` means "missing / not applicable" and propagates through every
// operation (missing ≠ zero); a zero denominator gives null (N/A), never 0 or Infinity.
// Rounding is half away from zero. No floats are used anywhere in this module.
export const FRACTION=18;
const SCALE=10n**18n;
const abs=x=>x<0n?-x:x;
// round(n / d) half away from zero, for BigInts
function divRound(n,d){
 if(d===0n)throw Error('division by zero');
 const neg=(n<0n)!==(d<0n),q=abs(n)/abs(d),r=abs(n)%abs(d),up=r*2n>=abs(d)?q+1n:q;
 return neg?-up:up;
}
// Parse a string, BigInt (integer), Number (finite, via its shortest decimal text) or decimal-ish into a scaled BigInt.
export function D(x){
 if(x===null||x===undefined||x==='')return null;
 if(typeof x==='bigint')return x*SCALE;
 if(typeof x==='number'){if(!Number.isFinite(x))throw Error('not a finite number: '+x);x=numberText(x);}
 const s=String(x).trim().replace(/,/g,'');
 const m=/^([+-])?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
 if(!m||(!m[2]&&!m[3]))throw Error('not a decimal number: '+x);
 let digits=(m[2]||'')+(m[3]||''),exp=(m[4]?Number(m[4]):0)-(m[3]||'').length+FRACTION;
 let v=BigInt(digits||'0');
 if(exp>=0)v*=10n**BigInt(exp);else v=divRound(v,10n**BigInt(-exp));
 return m[1]==='-'?-v:v;
}
const numberText=n=>{const s=String(n);return /e/i.test(s)?n.toFixed(20):s;};
export const isDec=x=>typeof x==='bigint';
export const ZERO=0n,ONE=SCALE;
const all=(...xs)=>xs.every(x=>x!==null&&x!==undefined);
export const add=(a,b)=>all(a,b)?a+b:null;
export const sub=(a,b)=>all(a,b)?a-b:null;
export const neg=a=>a===null?null:-a;
export const mul=(a,b)=>all(a,b)?divRound(a*b,SCALE):null;
export const div=(a,b)=>!all(a,b)||b===0n?null:divRound(a*SCALE,b);
export const cmp=(a,b)=>a<b?-1:a>b?1:0;
export const eq=(a,b)=>a===b;
export const sign=a=>a===null?null:a<0n?-1:a>0n?1:0;
export const min=(a,b)=>!all(a,b)?null:a<b?a:b;
export const max=(a,b)=>!all(a,b)?null:a>b?a:b;
export const absD=a=>a===null?null:abs(a);
// Σ of a list; any missing item makes the sum missing unless {skipMissing:true}.
export function sum(list,{skipMissing=false}={}){
 let t=0n,any=false;
 for(const x of list){if(x===null||x===undefined){if(skipMissing)continue;return null;}t+=x;any=true;}
 return any||!skipMissing?t:null;
}
// Round to dp decimal places (half away from zero); returns a scaled decimal.
export function round(a,dp){if(a===null)return null;const f=10n**BigInt(FRACTION-dp);return divRound(a,f)*f;}
// Floor toward −∞ to dp places.
export function floor(a,dp){if(a===null)return null;const f=10n**BigInt(FRACTION-dp);const q=a/f;return (a<0n&&a%f!==0n?q-1n:q)*f;}
// Text with exactly dp decimals (rounded half away from zero). null → null.
export function fixed(a,dp=6){
 if(a===null)return null;
 const r=round(a,dp),n=abs(r),f=10n**BigInt(FRACTION),int=n/f,frac=(n%f).toString().padStart(FRACTION,'0').slice(0,dp);
 return (r<0n?'-':'')+int.toString()+(dp?'.'+frac:'');
}
// Integer count of minor units at dp places (e.g. cents when dp=2).
export const units=(a,dp)=>a===null?null:round(a,dp)/10n**BigInt(FRACTION-dp);
export const fromUnits=(u,dp)=>u*10n**BigInt(FRACTION-dp);
// a^n for an integer n ≥ 0 (negative n → 1 / a^|n|; null if a = 0).
export function powInt(a,n){
 if(a===null)return null;if(!Number.isInteger(n))throw Error('powInt needs an integer exponent');
 if(n<0){const p=powInt(a,-n);return div(ONE,p);}
 let r=ONE,b=a,e=n;while(e>0){if(e&1)r=mul(r,b);b=mul(b,b);e>>=1;}return r;
}
// Integer n-th root of a non-negative BigInt (floor), Newton's method.
function irootN(x,n){
 if(x<0n)throw Error('root of a negative number');if(x<2n)return x;
 const N=BigInt(n);let y=1n<<BigInt(Math.ceil(x.toString(2).length/n));
 for(;;){const z=((N-1n)*y+x/(y**(N-1n)))/N;if(z>=y)return y;y=z;}
}
// a^(1/n) for a > 0 and an integer n ≥ 1; null for a ≤ 0 or missing (no real growth rate exists).
export function root(a,n){
 if(a===null||a<=0n)return null;if(!Number.isInteger(n)||n<1)throw Error('root needs an integer n ≥ 1');
 if(n===1)return a;
 // Compute with 9 guard digits, then round back to 18.
 const G=10n**9n,x=a*G;                         // scaled by 10^27
 const r=irootN(x*(SCALE*G)**BigInt(n-1),n);    // = root(a) scaled by 10^27
 return divRound(r,G);
}
// Fraction of a decimal as a JS number — for display only, never for authoritative math.
export const toNumber=a=>a===null?null:Number(fixed(a,FRACTION));
