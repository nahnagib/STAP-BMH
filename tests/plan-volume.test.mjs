// D-119: the plan is made in volume. Engine (volume → value at the row's ASP, months in volume with the value residual
// in the last month), the Admin's reference volume (Value ÷ ASP at the volume precision) and the one-off conversion of
// drafts typed in value: a new plan version, the old one kept, segments with the Admin / executives untouched, audited.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query,transaction} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {planFromVolume,CalcError} from '../lib/engine/calc.mjs';
import {valuesFromVolumes,distribute} from '../lib/engine/monthly-distribution.mjs';
import {getCycle} from '../lib/cycle/store.mjs';
import {previewConversion,commitConversion} from '../lib/cycle/convert-volume.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

test('engine: value = volume × ASP at the money precision; a value input becomes volume first; ASP locked; conflicts refused', ()=>{
 const p=planFromVolume({volume:'254380.44'},D('195.710124'));
 assert.equal(fixed(p.volume,2),'254380.44');assert.equal(fixed(p.value,2),fixed(D('254380.44')*D('195.710124')/10n**18n,2));assert.equal(p.typed,'volume');
 const v=planFromVolume({value:'1000'},'55');assert.equal(fixed(v.volume,6),'18.180000');assert.equal(fixed(v.value,2),'999.90');assert.equal(v.typed,'value');
 assert.equal(planFromVolume({},'50'),null);
 assert.throws(()=>planFromVolume({volume:'10'},null),CalcError);assert.throws(()=>planFromVolume({volume:'-1'},'5'),CalcError);
 assert.throws(()=>planFromVolume({volume:'10',asp:'7'},'5'),e=>e.code==='ASP_LOCKED');
 assert.throws(()=>planFromVolume({volume:'10',value:'100'},'5'),e=>e.code==='CONFLICT');
 assert.equal(fixed(planFromVolume({volume:'10',value:'50'},'5').value,2),'50.00','an agreeing value is accepted');
});
test('engine: monthly volume adds up exactly; monthly value = volume × ASP with the residual in the last month', ()=>{
 const w=Array.from({length:12},(_,i)=>D(String(i+1))),vol=D('1000.01'),asp=D('33.333333'),annual=D(fixed(D('1000.01')*D('33.333333')/10n**18n,2));
 const q=distribute(vol,w,2),v=valuesFromVolumes(q,asp,annual,2);
 assert.equal(fixed(sum(q),2),'1000.01');assert.equal(fixed(sum(v),2),fixed(annual,2));
 for(let i=0;i<11;i++)assert.equal(fixed(v[i],2),fixed(D(fixed(q[i]*asp/10n**18n,2)),2),'month '+(i+1));
});

let W,S;
test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});
test('the Admin types Value and ASP: the volume that goes down = Value ÷ ASP at the volume precision', async()=>{
 await W.setReferences({...W.references,MAJAAL:{...W.references.MAJAAL,B2B:['49784765.5','195.70988']}});
 const m=await ok(W.get('matrix',S.Admin),'matrix'),c=m.cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2B');
 assert.equal(c.volume,'254380.440000');assert.equal(c.value,'49784765.500000');
 await W.setReferences();
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December later'},S.Admin),'accept');
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 await completeWorkforce(W);
});
test('drafts typed in value are converted to volume in a new plan version; the old version is kept; a segment at the Admin is not touched', async()=>{
 const dir=await W.director(42),mc=W.cell('MAJAAL','B2C'),tc=W.cell('TIKA','B2C'),t=await W.table(dir.id,mc,S.Mohamed),[team,other]=t.rows.filter(r=>r.isScope);
 await W.allocate(dir.id,mc,[{child:team.id,volume:'5000'},{child:other.id,volume:'1000'}],S.Mohamed);
 const tt=(await W.table(dir.id,tc,S.Mohamed)).rows.find(r=>r.isScope);await W.allocate(dir.id,tc,[{child:tt.id,volume:'2500'}],S.Mohamed);
 // the rows as an older screen saved them: typed in value, volume derived from value
 await query("UPDATE allocation SET input_mode='VALUE',value=250000.40,volume=5000 WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3",[W.id,team.id,mc]);
 await query("UPDATE allocation SET input_mode='VALUE' WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3",[W.id,tt.id,tc]);
 await query("INSERT INTO segment_state(cycle_id,plan_version,company_channel_id,status) VALUES($1,1,$2,'AT_ADMIN')",[W.id,tc]);
 const c=await getCycle({query},W.id),p=await previewConversion({query},c);
 assert.equal(p.converted,1);assert.deepEqual(p.kept.map(k=>[k.node,k.status]),[[tt.id,'AT_ADMIN']]);
 assert.deepEqual([p.rows[0].after.volume,p.rows[0].after.value,p.rows[0].after.mode],['5000.010000','250000.500000','VOLUME'],'volume = value ÷ ASP 50 (2 decimals), value = volume × ASP');
 const admin={id:(await query("SELECT id FROM app_user WHERE display_name='Test Admin'")).rows[0].id,role:'Admin',display_name:'Test Admin'};
 const r=await transaction(async db=>commitConversion(db,admin,await getCycle(db,W.id,{lock:true})));
 assert.equal(r.previousVersion,1);assert.equal(r.newVersion,2);
 const row=v=>query('SELECT value::text v,volume::text q,input_mode m FROM allocation WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND company_channel_id=$4',[W.id,v,team.id,mc]).then(x=>x.rows[0]);
 assert.deepEqual(await row(1),{v:'250000.400000',q:'5000.000000',m:'VALUE'},'the old version is kept as it was');
 assert.deepEqual(await row(2),{v:'250000.500000',q:'5000.010000',m:'VOLUME'});
 assert.equal((await query('SELECT status FROM plan_version WHERE cycle_id=$1 AND version=1',[W.id])).rows[0].status,'SUPERSEDED');
 assert.equal((await query('SELECT input_mode m FROM allocation WHERE cycle_id=$1 AND plan_version=2 AND org_node_id=$2 AND company_channel_id=$3',[W.id,tt.id,tc])).rows[0].m,'VALUE','the segment at the Admin is untouched');
 const a=(await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='PLAN_CONVERTED_TO_VOLUME'",[W.id])).rows;
 assert.equal(a.length,1);assert.equal(a[0].before.rows[0].value,'250000.400000');assert.equal(a[0].after.rows[0].volume,'5000.010000');
 assert.deepEqual(r.unbalancedAfter.map(u=>[u.node,u.cell,u.remaining]),[[dir.id,mc,'-0.010000']],'the report lists the levels whose volume no longer adds up');
 assert.equal((await previewConversion({query},await getCycle({query},W.id))).converted,0,'a second run converts nothing');
});
