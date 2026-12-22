import React, {useState,useRef,useLayoutEffect} from 'react';
import {Minus, Plus, ChevronRight, LocateFixed, Pause, Play} from 'lucide-react';
import {formatCents} from '../core/money';
import type {WorldState} from '../core/types';
import './westLoop.css';
import {StreetTraffic} from './StreetTraffic';

import {DistrictDirectory, districts, findDistrict, type District} from './DistrictDirectory';
function Traffic({district}:{district:District}){
  const stacks=district==='west_loop'?[[411,531],[573,210],[162,345]]:district==='little_italy'?[[379,186],[468,603],[625,169]]:[];
  return <>
    <defs>
      <linearGradient id="steel" x2="0" y2="1"><stop stopColor="#e2cbaa"/><stop offset=".34" stopColor="#625e64"/><stop offset="1" stopColor="#242033"/></linearGradient>
      <radialGradient id="light"><stop stopColor="#ffdc81" stopOpacity=".8"/><stop offset="1" stopColor="#ff9921" stopOpacity="0"/></radialGradient>
    </defs>
    {district==='west_loop'&&<g>
      <animateTransform attributeName="transform" type="translate" from="870 24" to="-320 425" dur="17s" begin="-7s" repeatCount="indefinite"/>
      <g transform="skewY(-18.6)">
        {[0,65,130,195].map(x=><g key={x} transform={'translate('+x+' 0)'}>
          <path d="M0 0V-17L6 -21H68L63 -17V0Z" fill="url(#steel)" stroke="#211b25"/>
          <path d="M0 -17H63M0 -4H63" stroke="#baa98d"/>
          <path d="M0 -6H63" stroke="#902524" strokeWidth="2"/>
          {Array.from({length:10},(_,i)=><rect key={i} x={3+i*6} y="-14" width="4" height="6" fill={i%4?'#ffe09b':'#ab794d'}/>)}
        </g>)}
        <path d="M0 0L-12 -8V-23L-6 -26L6 -21L0 -17Z" fill="#595163" stroke="#261e26"/>
        <path d="M-10 -20L-2 -15V-10L-10 -15Z" fill="#231b22"/>
        {[-10,-3].map(x=><g key={x}><circle cx={x} cy={x*.6-5} r="10" fill="url(#light)"/><circle cx={x} cy={x*.6-5} r="1.6" fill="#fffacd"/></g>)}
      </g>
    </g>}
    <StreetTraffic district={district}/>
    {stacks.map(([x,y])=><g key={x} transform={'translate('+x+' '+y+')'}>
      {Array.from({length:12},(_,i)=><circle key={i} fill="#b8afad" opacity="0">
        <animateTransform attributeName="transform" type="translate" values="0 0;8 -34;48 -92" dur="6s" begin={-i/2+'s'} repeatCount="indefinite"/>
        <animate attributeName="r" values="3;14;31" dur="6s" begin={-i/2+'s'} repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0;.19;.09;0" dur="6s" begin={-i/2+'s'} repeatCount="indefinite"/>
      </circle>)}
    </g>)}
  </>
}

type Point={x:number,y:number};
const clamp=(v:number,limit:number)=>Math.min(limit,Math.max(-limit,v));
export function WestLoop({world,initial,onVisit,onAtlas,details,negotiate}:{
  world:WorldState,initial:string|null,onVisit:(id:string)=>void,onAtlas:()=>void,details:(id:string,review:boolean)=>void,negotiate:(id:string,qty:number)=>void
}){
  const frame=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({w:390,h:460});
  const [cam,setCam]=useState({x:0,y:0,z:1});
  const [paused,setPaused]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const scene=useRef<SVGSVGElement>(null);
  useLayoutEffect(()=>{
    if(paused)scene.current?.pauseAnimations();
    else scene.current?.unpauseAnimations();
  },[paused]);
  const district=findDistrict(initial)??'west_loop';
  const {sites,image}=districts[district];
  const site=sites.find(s=>s.id===initial)??sites[0];
  const points=useRef(new globalThis.Map<number,Point>());
  const property=world.properties[site.id];
  const offer=property.activeOffer;
  const item=offer&&offer.quantityAvailable>0?world.market[offer.commodityId]:null;
  useLayoutEffect(()=>{
    const el=frame.current!;
    const resize=()=>setSize({w:el.clientWidth,h:el.clientHeight});
    const observer=new ResizeObserver(resize);
    observer.observe(el);resize();
    return ()=>observer.disconnect();
  },[]);
  const base=Math.max(size.w,size.h);
  const side=base*cam.z;
  // Landscape crops the top of the square scene. Keep the railway in the opening frame.
  const bias=Math.max(0,base*.31625-size.h/2+48);
  const dx=clamp(cam.x,(side-size.w)/2),dy=clamp(cam.y+bias,(side-size.h)/2);
  function visit(id:string){
    points.current.clear();
    onVisit(id);
  }
  useLayoutEffect(()=>{
    const z=district==='the_loop'?1.28:1;
    setCam({x:(400-site.x)*base*z/800,y:(400-site.y)*base*z/800-bias,z});
  },[site,base,bias]);
  function adjust(scale:number,x=0,y=0,mx=0,my=0){
    setCam(c=>{
      const z=Math.max(1,Math.min(3,c.z*scale));
      const axis=(pos:number,d:number,anchor:number,length:number)=>
        clamp((clamp(pos,(base*c.z-length)/2)-anchor)*z/c.z+anchor+d,(base*z-length)/2);
      return {z,x:axis(c.x,x,mx,size.w),y:axis(c.y+bias,y,my,size.h)-bias};
    });
  }
  function move(e:React.PointerEvent){
    const p=points.current, old=p.get(e.pointerId);
    if(!old)return;
    const next={x:e.clientX,y:e.clientY};
    p.set(e.pointerId,next);
    const other=[...p.values()].find(pt=>pt!==next);
    if(!other)return adjust(1,next.x-old.x,next.y-old.y);
    const dist=(pt:Point)=>Math.max(8,Math.hypot(pt.x-other.x,pt.y-other.y));
    const rect=frame.current!.getBoundingClientRect();
    adjust(dist(next)/dist(old),(next.x-old.x)/2,(next.y-old.y)/2,
      (old.x+other.x-size.w)/2-rect.left,(old.y+other.y-size.h)/2-rect.top);
  }
  const screenX=(x:number)=>(size.w-side)/2+dx+x*side/800;
  const screenY=(y:number)=>(size.h-side)/2+dy+y*side/800;
  const labelOffset=clamp(screenX(site.x)-size.w/2,Math.max(0,size.w/2-83)) + size.w/2-screenX(site.x);
  return <section className="wl">
    <div className="wl-view" ref={frame} onWheel={e=>adjust(e.deltaY>0?.87:1.15)}
      onPointerDown={e=>{
        if((e.target as Element).closest('button')||points.current.size>=2)return;
        e.currentTarget.setPointerCapture(e.pointerId);
        points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
      }} onPointerMove={move} onLostPointerCapture={e=>points.current.delete(e.pointerId)}>
      <div className="wl-art" style={{backgroundImage:"url("+image+")",width:side,height:side,left:(size.w-side)/2+dx,top:(size.h-side)/2+dy}}>
        <div className="wl-light" style={{background:world.hour<6||world.hour>=21?'#07144b46':world.hour<9?'#ffab4321':world.hour<17?'#ffe6ad15':'#df430711'}}/>
        <svg ref={scene} style={{position:'relative'}} viewBox="0 0 800 800" width="100%" height="100%" aria-hidden="true">
          <polygon points={site.outline} stroke="#ffda71" strokeWidth="2" fill="#ffc84a12" style={{filter:'drop-shadow(0 0 3px orange)'}}/>
          <Traffic district={district}/>
        </svg>
        {sites.filter(s=>screenX(s.x)>=22&&screenX(s.x)<=size.w-22&&screenY(s.y)>=22&&screenY(s.y)<=size.h-22).map(s=><button key={s.id} className="wl-pin" style={{left:s.x/8+'%',top:s.y/8+'%'}}
          aria-label={world.properties[s.id].name} onClick={()=>{
            if(s===site)return details(s.id,false);
            visit(s.id);
          }}>
          <span><s.Icon size={20}/></span>
          {site===s&&<strong style={{transform:"translateX("+labelOffset+"px)"}}>{property.name}</strong>}
        </button>)}
      </div>
      <DistrictDirectory world={world} selected={district} visit={visit} atlas={onAtlas}/>
      <div className="wl-tools">
        <button aria-label="Zoom in" onClick={()=>adjust(1.32)}><Plus/></button>
        <button aria-label="Zoom out" onClick={()=>cam.z<=1?onAtlas():adjust(1/1.32)}><Minus/></button>
        <button aria-label="Center district" onClick={()=>setCam({x:0,y:0,z:1})}><LocateFixed size={20}/></button>
        <button aria-label={paused?'Resume motion':'Pause motion'} onClick={()=>setPaused(!paused)}>{paused?<Play size={17}/>:<Pause size={17}/>}</button>
      </div>
    </div>
    <div className="wl-panel">
      <button className="wl-title" onClick={()=>details(site.id,false)}>
        <span>{property.name}<em>{property.address}{offer?.isUnderground?' · Elevated heat':''}</em></span><ChevronRight/>
      </button>
      {item&&offer?<><div className="wl-price"><b>{item.name}</b><span>{offer.quantityAvailable} available</span><b>{formatCents(offer.unitPriceCents)} ea.</b></div>
        <div className="wl-actions"><button onClick={()=>negotiate(site.id,1)}>Negotiate</button>
          <button onClick={()=>details(site.id,true)}>Review {offer.side==='sell_to_player'?'purchase':'sale'}</button></div></>:
        <>
        <div className="wl-price"><b>{property.jobOpening?.title??property.ownerName}</b>
        <span>{property.jobOpening?formatCents(property.jobOpening.shiftWageCents)+' / shift':property.category}</span></div>
        <div className="wl-actions"><button onClick={onAtlas}>City atlas</button><button onClick={()=>details(site.id,false)}>{property.jobOpening?'View opening':'View property'}</button></div></>}
    </div>
  </section>
}
