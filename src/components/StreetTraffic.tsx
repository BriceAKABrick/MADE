import React from 'react';
import type {District} from './DistrictDirectory';

// Project the long axis along the road. The transverse axis is the diagonal
// across the hood. The visible end changes from grille to tail as travel reverses.
function Sedan({paint, inbound, taxi, angle}: {paint:string; inbound:boolean; taxi:boolean;angle:number}) {
  return <g transform={'skewY('+angle+')'} fill={paint} strokeLinejoin="round">
    <ellipse cy="1" rx="24" ry="7" fill="#130f1c" opacity=".68"/>
    <g transform={inbound?'scale(-1 1)':''}>
      <ellipse cx="37" rx="25" ry="7" fill="url(#light)" opacity=".62"/>
    </g>
    <path d="M-25 -9H11L25 3V6H-11L-25 -6Z" fill="#19161c"/>
    {/* Deck and hood, with reflections along the fender ridges. */}
    <path d="M-25 -14H11L25 -2H-11Z" stroke="#221825" strokeWidth=".8"/>
    <path d="M-25 -14H11L25 -2H-11Z" fill="url(#wl-sky)"/>
    <path d="M-22 -12H13M-12 -3H23" stroke="#ffe0ab" strokeWidth=".55" opacity=".7"/>
    <path d="M-11 -2H25V4H-11Z"/>
    <path d="M-11 -2H25V4H-11Z" fill="url(#wl-shade)"/>
    <path d="M-11 2H25" stroke="#15131b" strokeWidth=".85"/>
    <path d="M-11 3H25M-11 -2H25" stroke="#ffe1ad" strokeWidth=".48"/>
    <path d="M-1 -2V3M7 -2V3M15 -2V3" stroke="#281e21" strokeWidth=".4"/>
    <path d="M0 -.8H2M8 -.8H10" stroke="#e6cca2" strokeWidth=".55"/>
    {/* Front or back fascia, inset bumper and paired lamps. */}
    <g transform="matrix(1 .857 0 1 -25 -14)">
      <rect width="14" height="6" fill="#352832"/>
      <path d="M0 5H14M0 0H14" stroke="#e9cda8" strokeWidth=".7"/>
      <path d="M4 1H10M4 2H10M4 3H10" stroke="#9b918e" strokeWidth=".5"/>
      <rect x="5.4" y="3.5" width="3.2" height="1.6" fill="#ffe1ac"/>
      {[2,12].map(x=><g key={x}>
        <rect x={x-1.6} y=".9" width="3.2" height="2" fill={inbound?'#fff4d1':'#ff341f'}/>
        <circle cx={x} cy="2" r="5" fill="url(#light)" opacity={inbound?.73:.24}/>
      </g>)}
    </g>
    {[-5,18].map(x=><g key={x} transform={'translate('+x+' 4)'}>
      <circle r="3.45" fill="#100e17" stroke="#927560" strokeWidth=".45"/>
      <circle r="1.95" fill="url(#steel)"/><circle r=".9" fill="#413a40"/>
    </g>)}
    <path d="M-18 -13L-11 -19H1L17 -2H-6Z" stroke="#dbbc91" strokeWidth=".6"/>
    <path d="M-17 -13L-11 -18L-1 -9L-6 -3Z" fill="url(#wl-glass)" stroke="#d6bfa3" strokeWidth=".55"/>
    <path d="M-5 -2L-1 -8H11L17 -2Z" fill="#1a1d2c" stroke="#d6bfa3" strokeWidth=".7"/>
    <path d="M6 -8V-2M-4 -3H16" stroke="#e7c9a6" strokeWidth=".58"/>
    <path d="M-11 -19H1L12 -9H-1Z" stroke="#ffe3b4" strokeWidth=".6"/>
    <path d="M-11 -19H1L12 -9H-1Z" fill="url(#wl-sky)"/>
    {taxi&&<path d="M-3 -17H2L5 -14H0Z" fill="#ffe386" stroke="#6a472b" strokeWidth=".8"/>}
  </g>
}

function Walker({coat}:{coat:string}){
  return <g strokeLinecap="round">
    <ellipse cy=".6" rx="4" ry="1.35" fill="#1c1026" opacity=".6"/>
    {[-1,1].map(d=><g key={d}>
      <path stroke="#211d26" strokeWidth="1.85" fill="none">
        <animate attributeName="d" values={'M0 -8L'+d+' -4L'+3*d+' 0;M0 -8L0 -4L'+(-d)+' -1;M0 -8L'+(-d)+' -4L'+(-3*d)+' 0;M0 -8L0 -4L'+d+' -1;M0 -8L'+d+' -4L'+3*d+' 0'} dur=".94s" repeatCount="indefinite"/>
      </path>
      <path stroke={coat} strokeWidth="1.5">
        <animate attributeName="d" values={'M0 -13L'+(-3*d)+' -7;M0 -13L'+3*d+' -7;M0 -13L'+(-3*d)+' -7'} dur=".94s" repeatCount="indefinite"/>
      </path>
    </g>)}
    <path d="M-2 -14Q0 -16 2 -14L2.6 -6H-2.5Z" fill={coat}/>
    <path d="M-2 -13L-2.5 -7" stroke="#f2bc84" strokeWidth=".65"/>
    <circle cy="-16" r="2" fill="#bd835d"/>
    <path d="M-2 -16Q-2 -20 2 -17L1.8 -15Z" fill="#231a21"/>
  </g>
}

export function StreetTraffic({district}:{district:District}){
  const italy=district==='little_italy',loop=district==='the_loop';
  const walkers=italy?[
    [60,594,161,571,'#22212b'],[182,565,287,543,'#663632'],
    [355,521,453,496,'#322831'],[480,492,566,472,'#925332'],[634,458,763,432,'#272633']
  ] as const:loop?[
    [137,538,249,520,'#151623'],[356,501,400,491,'#58333c'],[526,474,621,455,'#373942'],
    [691,442,780,425,'#22222a'],[113,523,216,504,'#6a4431']
  ] as const:[
      [304,436,375,470,'#1c1b24'],
      [412,468,575,412,'#7d3625'],
      [605,404,658,381,'#252636'],
      [160,548,276,501,'#53433b'],
      [331,654,369,673,'#342e2f'],
      [469,720,514,742,'#413d52'],
      [320,294,361,281,'#292430'],
      [675,366,715,349,'#543a28']
  ] as const;
  return <>
    <defs>
      <linearGradient id="wl-sky" x2=".2" y2="1">
        <stop stopColor="#fff9e1" stopOpacity=".56"/><stop offset=".53" stopColor="#b9c4fa" stopOpacity=".17"/><stop offset="1" stopColor="#ffb052" stopOpacity=".35"/>
      </linearGradient>
      <linearGradient id="wl-glass" x2=".7" y2="1">
        <stop stopColor="#201e32"/><stop offset=".44" stopColor="#525372"/><stop offset=".5" stopColor="#383f58"/><stop offset="1" stopColor="#100f1b"/>
      </linearGradient>
      <linearGradient id="wl-shade" x2="0" y2="1">
        <stop stopColor="#1c1022" stopOpacity=".28"/><stop offset="1" stopColor="#150d21" stopOpacity=".78"/>
      </linearGradient>
    </defs>
    {/* The south side roofline occludes the near lane toward either edge. */}
    <clipPath id="wl-street">
      {italy?<path d="M0 0H800V541L685 563 678 548 679 573 585 594 522 613 487 618 486 601 453 611 453 627 337 655 302 659 246 692 158 751 0 712Z"/>:
        loop?<rect width="800" height="800"/>:
      <path d="M0 0H800V364L772 376 752 405 695 418V452L667 447 596 473 596 461 584 465 584 477 574 481 574 468 563 470 563 487 535 496 535 505 499 519 477 525 451 535 451 562 374 531 320 552 320 560 310 556 301 563 280 586 239 606 239 593 245 590 243 579 230 579 228 590 235 593 235 608 225 613 238 632 269 671 188 633 126 604 85 621 85 639 43 653 43 700 0 716Z"/>}
    </clipPath>
    {/* Matching durations and separated phases keep cars in each lane apart. */}
    <g clipPath="url(#wl-street)">
      {['#c9b693','#792f29','#273b56','#e49a15','#372734','#738392'].map((paint,i)=>{
        const inbound=i<3;
        return <g key={paint} transform={'translate(0 '+((inbound?-1:1)*(italy?24:loop?21:12))+')'}>
          <g>
            <animateMotion path={italy?(inbound?'M880 456L-80 710':'M-80 710L880 456'):
                loop?(inbound?'M880 480L-80 694':'M-80 694L880 480'):inbound?
              'M880 323L590 445 465 487 377 514 210 580 -80 713':
              'M-80 713L210 580 377 514 465 487 590 445 880 323'}
              dur="17s" begin={[-7.5,-1.7,-13,-7,-2.5,-13.2][i]+'s'} repeatCount="indefinite"/>
            <g transform={italy?'scale(1.75)':loop?'scale(1.44)':'scale(1)'}>
              <Sedan paint={paint} inbound={inbound} taxi={i===3} angle={italy?-15:loop?-12.5:-21}/>
            </g>
          </g>
        </g>
      })}
    </g>
    {/* Separate pavement sections between streetlights and loading doors. */}
    {walkers.map(([x,y,u,v,coat],i)=>{
      const seconds=Math.hypot(u-x,v-y)/6;
      return <g key={x}>
        <animateTransform attributeName="transform" type="translate"
          values={x+' '+y+';'+u+' '+v+';'+x+' '+y} dur={seconds+'s'}
          begin={-seconds*((i*0.37+.18)%1)+'s'} repeatCount="indefinite"/>
        <g transform={italy?'scale(1.85)':loop?'scale(1.55)':'scale(1)'}><Walker coat={coat}/></g>
      </g>
    })}
  </>
}
