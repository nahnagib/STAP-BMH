// Loads the demo seed into the seed database (runs inside withDb on that database, never on live).
import {query} from '../db.mjs';
export async function readDemoFixture(){return {users:[{code:'DEMO-ADMIN',name:'Demo Admin',role:'Admin'}]};}
export async function loadDemoFixture(fixture){
 for(const [code,name] of [['MAJAAL','Majaal'],['TIKA','Tika']])await query('INSERT INTO company(code,name) VALUES($1,$2) ON CONFLICT(code) DO NOTHING',[code,name]);
 for(const code of ['B2B','B2C'])await query('INSERT INTO segment(code,name) VALUES($1,$1) ON CONFLICT(code) DO NOTHING',[code]);
 // demo users have no password: they exist only in the demo store and are reached through the role switcher
 for(const u of fixture.users){const r=(await query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',[u.code,u.name])).rows[0];await query('INSERT INTO role_assignment(user_id,role) VALUES($1,$2)',[r.id,u.role]);}
 return {cycleId:null};
}
