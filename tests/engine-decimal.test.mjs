// Unit tests (no database): exact decimal arithmetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {D,add,sub,mul,div,fixed,round,floor,sum,powInt,root,units,fromUnits,sign} from '../lib/engine/decimal.mjs';

test('parse and print exactly; no binary float error', ()=>{
 assert.equal(fixed(add(D('0.1'),D('0.2')),18),'0.300000000000000000');
 assert.equal(fixed(D('1,200,000'),2),'1200000.00');
 assert.equal(fixed(D('-12.345'),2),'-12.35');      // half away from zero
 assert.equal(fixed(D('12.344999'),2),'12.34');
 assert.equal(fixed(D(0.1),3),'0.100');
 assert.equal(fixed(D('1e3'),0),'1000');
 assert.throws(()=>D('abc'));
});
test('missing propagates; zero denominator is N/A (null), never 0 or Infinity', ()=>{
 assert.equal(add(D('1'),null),null);
 assert.equal(mul(null,D('2')),null);
 assert.equal(div(D('5'),D('0')),null);
 assert.equal(div(D('5'),null),null);
 assert.equal(sum([D('1'),null]),null);
 assert.equal(fixed(sum([D('1'),null],{skipMissing:true}),0),'1');
 assert.equal(sum([],{skipMissing:true}),null);
 assert.equal(sign(null),null);
});
test('multiply / divide round half away from zero at 18 places', ()=>{
 assert.equal(fixed(div(D('1'),D('3')),18),'0.333333333333333333');
 assert.equal(fixed(div(D('2'),D('3')),18),'0.666666666666666667');
 assert.equal(fixed(div(D('400000'),D('12000')),4),'33.3333');
 assert.equal(fixed(mul(D('1.5'),D('-1.5')),2),'-2.25');
});
test('round / floor / minor units', ()=>{
 assert.equal(fixed(round(D('2.005'),2),2),'2.01');
 assert.equal(fixed(floor(D('2.009'),2),2),'2.00');
 assert.equal(fixed(floor(D('-2.001'),2),2),'-2.01');
 assert.equal(units(D('176117.8296'),2),17611783n);
 assert.equal(fixed(fromUnits(17611783n,2),2),'176117.83');
});
test('integer powers and roots are exact to 1e-15 or better', ()=>{
 assert.equal(fixed(powInt(D('1.1'),3),6),'1.331000');
 assert.equal(fixed(root(D('1.34'),2),10),'1.1575836903');
 assert.equal(fixed(root(D('1.6'),6),10),'1.0814837471');
 assert.equal(fixed(powInt(root(D('2'),2),2),15),'2.000000000000000');
 assert.equal(root(D('0'),2),null);
 assert.equal(root(D('-4'),2),null);
 assert.equal(fixed(powInt(D('2'),-2),2),'0.25');
});
