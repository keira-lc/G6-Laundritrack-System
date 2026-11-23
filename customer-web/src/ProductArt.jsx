import React from 'react';

// Flat illustrations of real laundry items. No image files are needed, so they always load,
// scale crisply on any screen, and work offline. Used by the storefront cart/catalog and the admin panel.
const N = '#172a43';   // outline
const Y = '#f6c744';   // brand yellow
const sw = { stroke: N, strokeWidth: 3, strokeLinejoin: 'round', strokeLinecap: 'round' };

// Real product photos (public/products/*.jpg). Every photo is pre-fitted to the same square frame.
// Wash & Fold (basket), Express, comforter and towels keep their built-in vector illustrations.
const PHOTOS = ['shirt', 'pants', 'dress', 'bag', 'detergent', 'softener'];

const ART = {
  shirt: <>
    <path d="M38 22l14-7c1 6 5 9 8 9s7-3 8-9l14 7 20 20-12 12-8-6v52H38V48l-8 6L18 42z" fill="#cfe0ff" {...sw}/>
    <path d="M52 15c1 6 5 9 8 9s7-3 8-9" fill="none" {...sw}/>
    <rect x="68" y="52" width="14" height="14" rx="2" fill="#fff" {...sw}/>
    <path d="M50 24l10 14 10-14" fill="none" {...sw} strokeWidth="2.5"/>
  </>,
  pants: <>
    <path d="M36 14h48l6 94H66L60 58l-6 50H30z" fill="#6f8fd8" {...sw}/>
    <path d="M36 24h48" fill="none" {...sw}/>
    <path d="M60 24v34" fill="none" {...sw} strokeWidth="2.5"/>
    <path d="M42 34c4 0 8 2 9 6" fill="none" {...sw} strokeWidth="2.5"/>
    <rect x="44" y="12" width="5" height="8" rx="1.5" fill={Y} {...sw} strokeWidth="2"/>
    <rect x="71" y="12" width="5" height="8" rx="1.5" fill={Y} {...sw} strokeWidth="2"/>
  </>,
  dress: <>
    <path d="M46 10l6 0 8 14 8-14 6 0-2 30 22 66H22l22-66z" fill="#f6b3c4" {...sw}/>
    <path d="M44 42h32" fill="none" {...sw}/>
    <rect x="54" y="38" width="12" height="9" rx="2" fill={Y} {...sw} strokeWidth="2.5"/>
    <path d="M34 92c10 5 42 5 52 0" fill="none" {...sw} strokeWidth="2.5"/>
  </>,
  basket: <>
    <rect x="30" y="26" width="60" height="14" rx="3" fill="#cfe0ff" {...sw}/>
    <rect x="26" y="40" width="68" height="14" rx="3" fill="#fff" {...sw}/>
    <rect x="32" y="54" width="56" height="14" rx="3" fill="#f6b3c4" {...sw}/>
    <path d="M18 62h84l-8 44H26z" fill={Y} {...sw}/>
    <path d="M22 78h76M26 94h68M45 64l-2 40M60 64v42M75 64l2 40" fill="none" {...sw} strokeWidth="2.2"/>
  </>,
  express: <>
    <rect x="26" y="30" width="60" height="13" rx="3" fill="#cfe0ff" {...sw}/>
    <rect x="22" y="43" width="68" height="13" rx="3" fill="#fff" {...sw}/>
    <path d="M14 62h84l-8 44H22z" fill={Y} {...sw}/>
    <path d="M18 78h76M22 94h68M42 64l-2 40M56 64v42M71 64l2 40" fill="none" {...sw} strokeWidth="2.2"/>
    <circle cx="92" cy="26" r="17" fill={N}/>
    <path d="M97 14L84 29h8l-4 14 14-17h-8z" fill={Y}/>
  </>,
  comforter: <>
    <rect x="14" y="30" width="92" height="68" rx="12" fill="#d9c9f5" {...sw}/>
    <path d="M14 56h92" fill="none" {...sw}/>
    <path d="M44 30v68M76 30v68" fill="none" {...sw} strokeWidth="2" strokeDasharray="2 6"/>
    <rect x="14" y="30" width="92" height="26" rx="12" fill="#efe6ff" {...sw}/>
    <path d="M30 78h6M54 78h6M78 78h6M30 90h6M54 90h6M78 90h6" fill="none" {...sw} strokeWidth="3"/>
  </>,
  towel: <>
    <rect x="20" y="74" width="80" height="24" rx="5" fill="#7fd1c3" {...sw}/>
    <rect x="24" y="50" width="72" height="24" rx="5" fill="#a9e3d8" {...sw}/>
    <rect x="28" y="26" width="64" height="24" rx="5" fill="#fff" {...sw}/>
    <path d="M34 34h52M34 42h52" fill="none" stroke="#7fd1c3" strokeWidth="3" strokeLinecap="round"/>
    <path d="M30 84h60" fill="none" {...sw} strokeWidth="2" strokeDasharray="2 5"/>
  </>,
  bag: <>
    <path d="M34 36c-8 16-10 44-4 62 1 5 6 8 12 8h36c6 0 11-3 12-8 6-18 4-46-4-62z" fill={Y} {...sw}/>
    <path d="M38 36c6 6 38 6 44 0" fill="none" {...sw}/>
    <path d="M44 38c-4-12-2-22 6-24 4-1 8 2 10 8 2-6 6-9 10-8 8 2 10 12 6 24" fill="none" {...sw}/>
    <rect x="44" y="60" width="32" height="26" rx="5" fill="#fff" {...sw} strokeWidth="2.5"/>
    <path d="M52 76c0-5 4-9 8-12 4 3 8 7 8 12a8 8 0 01-16 0z" fill="#8db5ff" stroke={N} strokeWidth="2.2"/>
  </>,
  detergent: <>
    <path d="M44 20h20v10H44z" fill={N}/>
    <path d="M62 24h18c6 0 9 4 9 9v8" fill="none" {...sw}/>
    <path d="M40 30h30c8 0 12 5 12 12v54c0 6-4 10-10 10H38c-6 0-10-4-10-10V44c0-8 5-14 12-14z" fill="#8db5ff" {...sw} transform="translate(2 0)"/>
    <rect x="34" y="56" width="42" height="34" rx="5" fill="#fff" {...sw} strokeWidth="2.5"/>
    <path d="M55 62c-6 8-9 12-9 17a9 9 0 0018 0c0-5-3-9-9-17z" fill={Y} stroke={N} strokeWidth="2.5"/>
  </>,
  softener: <>
    <path d="M46 14h28v12H46z" fill={N}/>
    <path d="M44 26h32l6 12v62c0 5-4 8-9 8H47c-5 0-9-3-9-8V38z" fill="#d9c9f5" {...sw}/>
    <rect x="42" y="52" width="36" height="40" rx="5" fill="#fff" {...sw} strokeWidth="2.5"/>
    <g transform="translate(60 72)" fill="#f6b3c4" stroke={N} strokeWidth="2">
      <circle cx="0" cy="-8" r="5"/><circle cx="8" cy="-2" r="5"/><circle cx="5" cy="7" r="5"/><circle cx="-5" cy="7" r="5"/><circle cx="-8" cy="-2" r="5"/>
      <circle cx="0" cy="0" r="4" fill={Y}/>
    </g>
  </>
};

// Choices for the admin "Product picture" selector.
export const ART_OPTIONS = [
  ['basket', 'Folded clothes basket (Wash & Fold)'],
  ['express', 'Express clothes basket'],
  ['shirt', 'Shirt'],
  ['pants', 'Pants'],
  ['dress', 'Dress'],
  ['comforter', 'Comforter / blanket'],
  ['towel', 'Towels & linens'],
  ['bag', 'Laundry bag'],
  ['detergent', 'Detergent bottle'],
  ['softener', 'Fabric conditioner']
];

export default function ProductArt({ name = 'basket', label = '', size = '100%', className = '' }) {
  if (PHOTOS.includes(name)) {
    return <img className={`product-svg product-photo ${className}`} src={`/products/${name}.jpg`} alt={label} aria-hidden={label ? undefined : 'true'} width={size} height={size} style={{ objectFit: 'contain' }} decoding="async" draggable="false" />;
  }
  const art = ART[name] || ART.basket;
  return <svg className={`product-svg ${className}`} width={size} height={size} viewBox="0 0 120 120" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'} focusable="false">{art}</svg>;
}
