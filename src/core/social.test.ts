import test from 'node:test';
import assert from 'node:assert/strict';
import {createNewWorld} from './worldGen';
import {dailyCircles} from './social';
import {addNPCMemory} from './npcEngine';
import {migrateWorldState} from './persistence';
import {continueNewCharacterInExistingWorld,advanceSimulationTime} from './simulation';
const input={
    firstName: 'Vincent',
    lastName: 'Bellucci',
    nickname: 'Vinny',
    gender: 'Male',
    age: 26,
    backgroundId: 'dockworker',
    homeNeighborhoodId: 'west_loop',
    strengthTrait: 'Steady under pressure',
    weaknessTrait: 'Stubborn pride',
    portraitId: 'portrait_player_1',
    seed:19861014
} as const;

function scenario(impact:number){
  const w=createNewWorld(input);
  const person=w.npcs.npc_romano_broker;
  const listener=Object.values(w.npcs).find(n=>n.circle?.some(c=>c.id===person.id&&c.affinity>0))!;
  addNPCMemory(person,{category:impact>0?'favor':'unpaid_debt',day:1,summary:'Direct report',sourceNpcId:'player',
    financialImpactCents:0,emotionalImpact:impact,importance:70,confidence:100});
  return {w,person,listener};
}
test('Older saves acquire stable bounded circles',()=>{
  const {w}=scenario(10);
  for(const n of Object.values(w.npcs))delete n.circle;
  const loaded=migrateWorldState(w);
  for(const n of Object.values(loaded.npcs)){
    assert.ok(n.circle&&n.circle.length<=5);
    assert.ok(n.circle.every(c=>c.id!==n.id&&loaded.npcs[c.id]));
  }
  assert.deepEqual(migrateWorldState(loaded).npcs,loaded.npcs);
});
for(const impact of [14,-18])test('Firsthand report changes trust once, impact '+impact,()=>{
  const {w,person,listener}=scenario(impact);
  const old=listener.relationshipToPlayer.trust;
  advanceSimulationTime(w,1440);
  const change=listener.relationshipToPlayer.trust-old;
  assert.equal(Math.sign(change),Math.sign(impact));
  assert.ok(Math.abs(change)<=4);
  assert.equal(listener.memories[0].sourceNpcId,person.id);
  const next=migrateWorldState(w);
  dailyCircles(next);
  assert.equal(next.npcs[listener.id].relationshipToPlayer.trust,old+change);
  assert.ok(Object.values(next.npcs).every(n=>n.memories.every(m=>m.category!=='gossip'||!m.sourceNpcId||m.sourceNpcId===person.id)));
});
test('Succession keeps connections without transmitting predecessor behavior',()=>{
  const {w,listener}=scenario(-20);
  continueNewCharacterInExistingWorld(w,{...input,firstName:'Tom'});
  dailyCircles(w);
  assert.equal(listener.relationshipToPlayer.trust,0);
  assert.ok(listener.circle?.length);
});
