import type {Release} from './release-data';

// Original sample collection marks. Inline vectors work equally well in a
// compact token list and a large Card. No remote images or wallet metadata.
const ink='#17122a', ivory='#fffbe9';
const designs:Record<string,[string,string,string,string]>={
  '10X':['#592ab1','#c688ff','#b478ff','M36 59Q28 28 48 26L67 40Q85 34 103 40L124 29Q137 35 126 62C155 123 94 133 61 125Q16 117 36 59Z'],
  YOLK:['#ff7140','#ffdd93','#ffbc22','M29 87A51 52 0 1 1 131 87A51 44 0 0 1 29 87Z'],
  WISP:['#633dcd','#c48ffc','#fff8ee','M29 129V76C29 7 131 8 131 76V129L112 117L95 132L79 119L60 132L45 119Z'],
  DRIP:['#115ccb','#6df3df','#67d6ff','M80 16C73 47 30 56 30 91A50 48 0 1 0 130 91C128 54 94 50 80 16Z'],
  ZAP:['#ef3d53','#ff9565','#ffea37','M76 21H119L99 53H141L63 146L70 108H21Z'],
  PEARL:['#387596','#94ecdf','#f8dcff','M36 83A44 44 0 1 1 124 83A44 44 0 1 1 36 83Z'],
  LOAF:['#a14324','#ffb425','#ffd381','M40 71C9 62 25 30 55 34Q80 19 105 34C137 29 151 61 120 71V123Q80 132 40 123Z'],
  PICO:['#2a9d79','#b6f06f','#fdeb52','M27 104Q10 55 62 44Q55 28 68 22L84 38Q97 21 112 29L100 46Q146 61 131 104C116 140 47 143 27 104Z'],
  RING:['#5730bb','#ff85be','#ffb461','M31 80A49 48 0 1 1 129 80A49 48 0 1 1 31 80Z'],
  LAVA:['#be1834','#ff7948','#ff9c31','M34 110Q15 83 42 47L51 61Q74 42 68 14Q105 23 109 61L125 42Q152 88 119 122Q75 151 34 110Z'],
  BYTE:['#0440ac','#35c8fa','#b0f465','M33 49Q33 34 47 34H113Q127 34 127 49V113Q127 131 111 131H49Q33 131 33 115Z'],
  BLOB:['#ae2d72','#ff97ad','#ff98d9','M30 77Q26 49 49 42C65 15 112 23 117 56Q150 74 128 99Q145 134 102 124Q77 145 58 126Q14 136 29 103Q10 92 30 77Z'],
  FLUX:['#2035ae','#81dbff','#ff5462','M30 33H65V82Q80 102 95 82V33H130V84C130 151 30 151 30 84Z'],
  PUFF:['#2e7cd6','#7bd9f8','#fff4d5','M48 118C8 122 4 69 38 66Q41 44 59 46C67 18 109 20 110 54Q128 52 128 70C155 81 144 120 118 118Z'],
  NOVA:['#6833cd','#f780ff','#ebff57','M80 12L101 53L148 58L112 91L122 139L80 116L37 139L48 91L12 58L59 53Z'],
};
function Extras({symbol:s}:{symbol:string}){
  switch(s){
    case 'BYTE':return <><rect x="45" y="47" width="70" height="48" rx="9" fill="#304059" strokeWidth="4"/><path d="M53 112H69M61 104V120"/><circle cx="99" cy="115" r="4" fill={ink}/><circle cx="112" cy="108" r="4" fill={ink}/></>;
    case 'RING':return <path d="M32 79C-27 127 69 130 140 69Q159 49 121 53L127 64C152 63 40 121 30 97L36 92Z" strokeWidth="4" fill="#ffeb76"/>;
    case 'PICO':return <path d="M64 94L80 84L96 94L80 106Z" fill="#ff8737" strokeWidth="4"/>;
    case 'LOAF':return <path d="M51 51Q78 41 107 50" stroke="#fff1be" strokeWidth="9"/>;
    case 'FLUX':return <path d="M30 34H65V62H30ZM95 34H130V62H95Z" fill={ivory} strokeWidth="4"/>;
    case 'DRIP':case 'PEARL':return <path d="M50 65Q55 55 67 52" stroke="white" strokeWidth="9"/>;
    case 'LAVA':return <path d="M57 112Q80 107 84 87Q96 105 114 109Q85 140 57 112" fill="#ffdf40" stroke="none"/>;
    default:return null;
  }
}
export function SeriesArt({release,className}:{release:Release;className?:string}){
  const s=release.ticker;
  const [base,light,colour,d]=designs[s]??designs['10X'];
  const dark=s==='BYTE',shades=['NOVA','10X','BLOB','LOAF','PUFF'].includes(s);
  const eyes=s==='FLUX'?24:s==='ZAP'?17:14;
  return <svg viewBox="0 0 160 160" width="160" height="160" aria-hidden="true" className={className}>
    <rect width="160" height="160" fill={base}/>
    <circle cx="80" cy="79" r="70" fill={light} opacity=".55"/>
    <path d="M0 57L160 1V23L0 83ZM0 140L160 78V127L70 160H0ZM92 160L160 136V144L115 160Z" fill={light} opacity=".55"/>
    <ellipse cx="80" cy="141" rx="42" ry="6" fill={ink} opacity=".26"/>
    <g transform={s==='RING'?'rotate(-9 80 80)':s==='NOVA'?'rotate(8 80 80)':'rotate(-5 80 80)'} stroke={ink} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round">
      {s==='YOLK'&&<path d="M23 61Q18 23 63 28Q96 4 116 35Q153 35 135 74C163 108 129 147 99 137Q58 158 38 126Q-9 115 23 61Z" fill={ivory}/>}
      {s==='PEARL'&&<path d="M18 92L8 70L29 42L45 39L53 23L80 15L107 23L115 39L131 42L152 70L142 92L95 138H65Z" fill="#ff86bc"/>}
      <path d={d} fill={ink} transform="translate(1 4)"/><path d={d} fill={colour}/>
      <Extras symbol={s}/>
      <g transform={dark?'translate(0 -7)':s==='FLUX'?'translate(0 10)':'translate(0 0)'}>
        {shades?<><path d="M37 63H123L119 80Q117 89 103 89Q87 89 84 75H76Q73 89 57 89Q42 89 40 80Z" fill={ink} strokeWidth="3"/>
          <path d="M52 78L60 69M97 78L105 69M63 78L70 70" stroke={ivory} strokeWidth="3"/></>:
          [80-eyes,80+eyes].map(x=><g key={x}><ellipse cx={x} cy="75" rx="6" ry="10" stroke="none" fill={dark?'#d6ff67':ink}/><circle cx={x-1} cy="71" r="1.7" stroke="none" fill="white"/></g>)}
        {!['PICO','RING','BYTE'].includes(s)&&<path d="M71 96Q80 105 89 95" fill="none" strokeWidth="4"/>}
      </g>
    </g>
    <path d="M24 17L27 27L37 31L27 34L24 45L21 34L11 31L21 27ZM137 108L141 120L152 124L141 128L137 140L133 128L122 124L133 120ZM133 17L135 24L142 26L135 28L133 35L131 28L124 26L131 24Z" fill="white"/>
  </svg>;
}
