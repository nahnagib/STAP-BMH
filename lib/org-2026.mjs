// The 2026 organisation as decided by the owner (STAP-rebuild-prompt.md Part 2 and the approved plan).
// Only selling B2B and B2C teams are part of STAP; Backoffice and Inter Company teams are not.
// Names are the owner's list; keys come from Org_Hierarchy, plus four new keys for teams missing there.
export const TEAMS=[
 {key:'MJ-BEN-BC-05',name:'مبيعات الإدارة',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:true,isNew:true,notes:"Mohamed Eljhawi's own sales (B2C cascade)"},
 {key:'MJ-EST-BB-02',name:'التوزيع',company:'Majaal',city:null,region:'East',segment:'B2B',active:true,isNew:true},
 {key:'MJ-BD-BC-01',name:'فريق معرض  البيضاء',company:'Majaal',city:'Baida',region:'East',segment:'B2C',active:true},
 {key:'MJ-BEN-BC-01',name:'فريق المعرض الرئيسي',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:true},
 {key:'MJ-BEN-BC-06',name:'فريق معرض بودزيرة',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:false,isNew:true},
 {key:'MJ-BEN-BC-07',name:'فريق الهواري',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:false,isNew:true},
 {key:'MJ-BEN-BC-04',name:'Majaal Signature',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:true,renamedFrom:'Majaal Signiture'},
 {key:'MJ-BEN-FO-02',name:'Factory Outlet',company:'Majaal',city:'Benghazi',region:'East',segment:'B2C',active:true},
 {key:'MJ-DR-BC-01',name:'فريق معرض درنة',company:'Majaal',city:'Darna',region:'East',segment:'B2C',active:true},
 {key:'MJ-EST-BB',name:'مبيعات الشركات',company:'Majaal',city:null,region:'East',segment:'B2B',active:true},
 {key:'MJ-TBR-BC-01',name:'فريق معرض طبرق',company:'Majaal',city:'Tobruk',region:'East',segment:'B2C',active:true},
 {key:'MJ-WST-BB',name:'مبيعات الشركات - غرب',company:'Majaal',city:null,region:'West',segment:'B2B',active:true,renamedFrom:'مبيعات الشركات - الغرب'},
 {key:'TK-BEN-BC-03',name:'مبيعات الهواري',company:'Tika',city:'Benghazi',region:'East',segment:'B2C',active:true},
 {key:'TK-BEN-BC-04',name:'مبيعات سوق مواد البناء',company:'Tika',city:'Benghazi',region:'East',segment:'B2C',active:true},
 {key:'TK-BEN-BC-05',name:'Tripoli Road',company:'Tika',city:'Benghazi',region:'East',segment:'B2C',active:true},
 {key:'TK-CNT-BB',name:'مبيعات مصراتة B2B',company:'Tika',city:null,region:'Central',segment:'B2B',active:true},
 {key:'TK-EST-BB',name:'مبيعات المنطقة الشرقية B2B',company:'Tika',city:null,region:'East',segment:'B2B',active:true},
 {key:'TK-MST-BC-01',name:'مبيعات مصراتة',company:'Tika',city:'Misrata',region:'Central',segment:'B2C',active:true},
 {key:'TK-TRI-BC-01',name:'مبيعات 11 يونيو',company:'Tika',city:'Tripoli',region:'West',segment:'B2C',active:true},
 {key:'TK-TRI-BC-02',name:'مبيعات السراج',company:'Tika',city:'Tripoli',region:'West',segment:'B2C',active:true},
 {key:'TK-TRI-BC-03',name:'مبيعات الدعوة الاسلامية',company:'Tika',city:'Tripoli',region:'West',segment:'B2C',active:true},
 {key:'TK-WST-BB',name:'مبيعات طرابلس B2B',company:'Tika',city:null,region:'West',segment:'B2B',active:true},
];
// Keys that belong to Backoffice / Inter Company teams: never created, their rows never imported.
export const EXCLUDED_TEAM_KEYS=['TK-BMH-IC','MJ-BO-01','MJ-BO-02','MJ-BO-03','TK-BO-01'];
// Rule-based manager scope (decisions 1–3): a new team with the same company, segment and region falls under
// the manager automatically. region null = any region. B2C has no Sales Managers (decision 5).
export const MANAGER_RULES=[
 {employee:53,company:'Majaal',segment:'B2B',region:null},    // Muhaned Eljahawi: every Majaal B2B team
 {employee:37,company:'Tika',segment:'B2B',region:'East'},    // Marwan Alabbar
 {employee:34,company:'Tika',segment:'B2B',region:'West'},    // Ibrahim Garguom
 {employee:34,company:'Tika',segment:'B2B',region:'Central'},
];
export const DIRECTORS=[{employee:54,segment:'B2B'},{employee:42,segment:'B2C'}];   // Mustapha Shaddad, Mohamed Eljhawi
// One login per Director, Manager and Team Leader. No email or password: the Admin issues them (step 5).
export const LOGINS=[
 {employee:54,role:'Director'},{employee:42,role:'Director'},
 {employee:53,role:'Sales Manager'},{employee:37,role:'Sales Manager'},{employee:34,role:'Sales Manager'},
 {employee:63,role:'Team Leader'},
];
export const HISTORY_START='2025-01-01';
// The manager rule covering a team (region-specific before any-region), the same as the database view.
export function managerFor(team,rules=MANAGER_RULES){
 const m=rules.filter(r=>r.company===team.company&&r.segment===team.segment&&(r.region===team.region||r.region===null));
 return (m.find(r=>r.region!==null)||m[0])?.employee??null;
}
export const directorFor=(segment,directors=DIRECTORS)=>directors.find(d=>d.segment===segment)?.employee??null;
// Ranks the owner assumed for people with no Rank_History row (decided 22 Nov 2026): Junior for their whole
// time in seat. Stored with assumed=true so the rank prognosis shows them as assumed, not recorded.
export const ASSUMED_RANKS=[{employee:15,rank:'Junior'},{employee:44,rank:'Junior'}];   // Anas Alshlmany, Mohamed Qataf
