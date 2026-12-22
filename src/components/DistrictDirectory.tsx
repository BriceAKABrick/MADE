import {useRef} from 'react';
import {Map,ChevronRight,X,Landmark,Warehouse,Box,Utensils,Wine,Scale,Shield,BookOpen} from 'lucide-react';
import type {WorldState} from '../core/types';
import {formatCents} from '../core/money';

export const districts={
  west_loop:{image:'/west-loop.webp',sites:[
    {id:'prop_west_loop_depot', x:398,y:326,Icon:Warehouse,outline:'263,327 427,275 539,318 368,368'},
    {id:'prop_fulton_cold_storage',x:260,y:182,Icon:Box,outline:'151,114 242,84 378,118 280,143'}
  ]},
  little_italy:{image:'/little-italy.webp',sites:[
    {id:'prop_taylor_tavern',x:436,y:308,Icon:Wine,outline:'264,210 382,186 560,216 403,233'},
    {id:'prop_moretti_imports',x:137,y:343,Icon:Warehouse,outline:'0,296 117,274 278,319 0,359'},
    {id:'prop_trattoria_san_marco',x:686,y:272,Icon:Utensils,outline:'549,195 701,185 774,203 608,218'}
  ]},
  the_loop:{image:'/loop.webp',sites:[
    {id:'prop_lasalle_accounting',x:356,y:321,Icon:BookOpen,outline:'287,163 432,165 432,390 290,405'},
    {id:'prop_bellini_exchange',x:159,y:371,Icon:Landmark,outline:'48,254 166,201 266,249 266,466 49,516'},
    {id:'prop_dearborn_chambers',x:545,y:296,Icon:Scale,outline:'449,147 639,145 639,427 449,456'},
    {id:'prop_central_precinct',x:721,y:286,Icon:Shield,outline:'648,214 790,207 790,405 648,429'}
  ]},
};
export type District=keyof typeof districts;
export const districtKeys=Object.keys(districts) as District[];
export function findDistrict(id:string|null){
  return districtKeys.find(d=>districts[d].sites.some(s=>s.id===id));
}

export function DistrictDirectory({world,selected,visit,atlas}:{
  world:WorldState;selected:District;visit:(id:string)=>void;atlas:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null);
  return <>
    <button className="wl-atlas" aria-label="Choose neighborhood" onClick={()=>dialog.current?.showModal()}>
      <Map size={18}/>{world.neighborhoods[selected].name}<ChevronRight size={16}/>
    </button>
    <dialog className="district-book" aria-label="Chicago neighborhoods" ref={dialog}>
      <header><h2>Chicago <small>1986</small></h2><button aria-label="Close neighborhoods" onClick={()=>dialog.current?.close()}><X/></button></header>
      <button className="full-atlas" onClick={atlas}><Map size={18}/> City atlas · All neighborhoods <ChevronRight size={18}/></button>
      {districtKeys.map(d=><section key={d}>
        <h3 style={{backgroundImage:'linear-gradient(90deg,#03150fee,transparent),url('+districts[d].image+')'}}>{world.neighborhoods[d].name}</h3>
        {districts[d].sites.map(({id,Icon})=>{
          const p=world.properties[id],o=p.activeOffer;
          return <button key={id} onClick={()=>{dialog.current?.close();visit(id)}}>
            <Icon size={19}/><span>{p.name}
              <small>{o&&o.quantityAvailable>0?(o.side==='sell_to_player'?'Offers ':'Buys ')+world.market[o.commodityId].name+' · '+formatCents(o.unitPriceCents):
                p.jobOpening?p.jobOpening.title+' · '+formatCents(p.jobOpening.shiftWageCents)+'/shift':p.address}</small>
            </span><ChevronRight size={16}/>
          </button>
        })}
      </section>)}
    </dialog>
  </>
}
