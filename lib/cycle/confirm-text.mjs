// The typed confirmation of a plan delete (D-96), shared by the screen (enable / hint) and the server (decides).
// Accepted: the plan's name or its planning year, with Western or Arabic-Indic digits (٠-٩, ۰-۹), surrounding and
// repeated spaces ignored, case ignored. Pure, no dependencies.
const DIGITS=/[٠-٩۰-۹]/g;
export function normalizeConfirm(s){
 return String(s??'').replace(DIGITS,d=>String((d.charCodeAt(0)&0xF)%10)).replace(/[\s‎‏⁦-⁩]+/g,' ').trim().toLowerCase();
}
export function confirmMatches(typed,{name,planningYear}={}){
 const t=normalizeConfirm(typed);
 if(!t)return false;
 return t===normalizeConfirm(name)||(planningYear!==undefined&&planningYear!==null&&t===String(planningYear));
}
