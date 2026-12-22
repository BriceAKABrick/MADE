import type {NPC,WorldState,NPCMemory} from './types';
import {addNPCMemory} from './npcEngine';

export interface Contact {
  id:string;
  via:'work'|'family'|'neighborhood';
  affinity:number;
  conversations:number;
}

const bound=(n:number)=>Math.max(-100,Math.min(100,n));

// Directed relationships. A co-worker can respect someone who dislikes them.
// Keep a small circle per person instead of serializing an N x N matrix.
export function ensureCircles(world:WorldState){
  const people=Object.values(world.npcs);
  for(const person of people){
    if(person.circle)continue;
    const links:Contact[]=[];
    for(const other of people){
      if(other===person)continue;
      const work=person.workPropertyId && person.workPropertyId===other.workPropertyId;
      const family=person.organizationId && person.organizationId===other.organizationId;
      const local=person.neighborhoodId===other.neighborhoodId;
      if(!work&&!family&&!local)continue;
      const p=person.personality,q=other.personality;
      const affinity=Math.round((work?27:family?22:12)+(p.sociability+q.honesty-p.caution-q.aggression)/4);
      links.push({id:other.id,affinity,via:work?'work':family?'family':'neighborhood',conversations:0});
    }
    person.circle=links.sort((a,b)=>b.affinity-a.affinity).slice(0,5);
  }
}

const topics:Partial<Record<NPCMemory['category'],string>>={
  favor:'kept a promise',deal_success:'honored a deal',deal_failed:'pushed a bad deal',
  unpaid_debt:'missed a payment',broken_promise:'broke a promise',betrayal:'betrayed a contact',
  insult:'insulted a contact',kick_up:'paid family dues'
};

function report(person:NPC,source:NPC,story:NPCMemory,confidence:number,day:number){
  const magnitude=Math.min(4,Math.max(1,Math.round(Math.abs(story.emotionalImpact)*confidence/500)));
  const rel=person.relationshipToPlayer;
  const before=rel.trust;
  rel.trust=bound(before+Math.sign(story.emotionalImpact)*magnitude);
  const change=rel.trust-before;
  const summary=source.firstName+' '+source.lastName+' said you '+topics[story.category]+'. Trust '+(change>0?'+':'')+change+'.';
  if(change)rel.lastChangeReason=summary;
  addNPCMemory(person,{category:'gossip',day,sourceNpcId:source.id,summary,confidence,
    emotionalImpact:change,importance:35,financialImpactCents:0});
}

// One conversation per listener per day. Only firsthand accounts can spread.
// No money moves, no player discovery, and no draws from the economy RNG.
export function dailyCircles(world:WorldState){
  ensureCircles(world);
  const stories=new Map<string,NPCMemory>();
  for(const source of Object.values(world.npcs)){
    for(const m of source.memories){
      if(m.reported || m.sourceNpcId!=='player'|| !topics[m.category] || !m.emotionalImpact ||
        m.day<world.day-1 || m.day>world.day)continue;
      m.reported=true;
      if(m.importance>(stories.get(source.id)?.importance??0))stories.set(source.id,m);
    }
  }
  for(const listener of Object.values(world.npcs)){
    const links=listener.circle!;
    if(!links.length)continue;
    const link=links.find(l=>l.affinity>0&&stories.has(l.id))??links[(world.day+listener.id.length)%links.length];
    const source=world.npcs[link.id];
    if(!source)continue;
    const a=listener.personality,b=source.personality;
    const tension=a.pride+b.aggression-a.empathy-b.honesty;
    const target=bound(20-Math.round(tension/2)+(link.via==='neighborhood'?0:12));
    link.affinity=bound(link.affinity+Math.sign(target-link.affinity));
    link.conversations++;
    const story=stories.get(source.id);
    if(!story||link.affinity<=0)continue;
    const confidence=Math.min(90,Math.round(story.confidence*(40+link.affinity*.4+b.honesty*.25-a.caution*.18)/100));
    if(confidence>=35)report(listener,source,story,confidence,world.day);
  }
}
