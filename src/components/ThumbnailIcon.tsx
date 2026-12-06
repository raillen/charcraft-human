import React from 'react';

interface ThumbnailIconProps {
  kind:
    | 'artStyle'
    | 'hair'
    | 'eye'
    | 'eyebrow'
    | 'mouth'
    | 'top'
    | 'bottom'
    | 'shoe'
    | 'pattern'
    | 'accessory';
  id: string;
  accent?: string;
}

export const ThumbnailIcon: React.FC<ThumbnailIconProps> = ({ kind, id, accent = '#2563EB' }) => {
  if (kind === 'artStyle') {
    if (id === 'voxel') {
      return (
        <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none" aria-hidden="true">
          <rect x="8" y="6" width="20" height="20" stroke="currentColor" strokeWidth="1.8" fill={accent} fillOpacity="0.16" />
          <rect x="13" y="13" width="3" height="3" fill="currentColor" />
          <rect x="20" y="13" width="3" height="3" fill="currentColor" />
          <rect x="14" y="20" width="8" height="2" fill="currentColor" />
          <rect x="10" y="26" width="16" height="6" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none" aria-hidden="true">
        <path d="M18 4C25 4 29 9 29 16C29 23 24 28 18 30C12 28 7 23 7 16C7 9 11 4 18 4Z" stroke="currentColor" strokeWidth="1.7" fill={accent} fillOpacity="0.16" />
        <path d="M12 15C13.5 13.8 15.2 13.8 16.2 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M19.8 15C21 13.8 22.8 13.8 24 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M14 22C16 24 20 24 22 22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'eye') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5" fill="none" aria-hidden="true">
        {id === 'pixel' ? (
          <>
            <rect x="6" y="7" width="10" height="8" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.2" />
            <rect x="10" y="8" width="5" height="6" fill={accent} />
            <rect x="11" y="9" width="2.5" height="4" fill="#111" />
            <rect x="24" y="7" width="10" height="8" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.2" />
            <rect x="25" y="8" width="5" height="6" fill={accent} />
            <rect x="26" y="9" width="2.5" height="4" fill="#111" />
          </>
        ) : id === 'minimal' ? (
          <>
            <ellipse cx="12" cy="12" rx="2.6" ry="3.6" fill="currentColor" />
            <ellipse cx="28" cy="12" rx="2.6" ry="3.6" fill="currentColor" />
          </>
        ) : id === 'button' ? (
          <>
            <circle cx="12" cy="12" r="5" fill="currentColor" />
            <circle cx="10.5" cy="10.5" r="0.9" fill="#FFF" />
            <circle cx="13.5" cy="13.5" r="0.9" fill="#FFF" />
            <circle cx="28" cy="12" r="5" fill="currentColor" />
            <circle cx="26.5" cy="10.5" r="0.9" fill="#FFF" />
            <circle cx="29.5" cy="13.5" r="0.9" fill="#FFF" />
          </>
        ) : id === 'half_closed' ? (
          <>
            <ellipse cx="12" cy="13" rx="5" ry="3.2" fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="12" cy="13.5" r="2.2" fill={accent} />
            <line x1="6" y1="10.5" x2="18" y2="10.5" stroke="currentColor" strokeWidth="1.8" />
            <ellipse cx="28" cy="13" rx="5" ry="3.2" fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="28" cy="13.5" r="2.2" fill={accent} />
            <line x1="22" y1="10.5" x2="34" y2="10.5" stroke="currentColor" strokeWidth="1.8" />
          </>
        ) : id === 'determined' ? (
          <>
            <ellipse cx="12" cy="13" rx="4.8" ry="3.8" fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="12.5" cy="13" r="2.3" fill={accent} />
            <line x1="6" y1="8" x2="17.5" y2="11" stroke="currentColor" strokeWidth="2" />
            <ellipse cx="28" cy="13" rx="4.8" ry="3.8" fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="27.5" cy="13" r="2.3" fill={accent} />
            <line x1="34" y1="8" x2="22.5" y2="11" stroke="currentColor" strokeWidth="2" />
          </>
        ) : (
          <>
            <ellipse cx="12" cy="12" rx={id === 'large_cartoon' ? 5.6 : 4.8} ry={id === 'anime' ? 6.2 : 5.2} fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="12" cy="12.4" r={id === 'anime' ? 3.2 : 2.6} fill={accent} />
            <circle cx="12" cy="12.5" r="1.4" fill="#111" />
            <circle cx="10.8" cy="10.6" r="1" fill="#FFF" />
            <ellipse cx="28" cy="12" rx={id === 'large_cartoon' ? 5.6 : 4.8} ry={id === 'anime' ? 6.2 : 5.2} fill="#FFF" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="28" cy="12.4" r={id === 'anime' ? 3.2 : 2.6} fill={accent} />
            <circle cx="28" cy="12.5" r="1.4" fill="#111" />
            <circle cx="26.8" cy="10.6" r="1" fill="#FFF" />
          </>
        )}
      </svg>
    );
  }

  if (kind === 'mouth') {
    return (
      <svg viewBox="0 0 36 20" className="w-7 h-4" fill="none" aria-hidden="true">
        {id === 'smile' && <path d="M9 8C12 14 24 14 27 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        {id === 'grin' && (
          <>
            <path d="M8 7H28C26 14 10 14 8 7Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />
            <line x1="11" y1="9" x2="25" y2="9" stroke="currentColor" strokeWidth="1.3" />
          </>
        )}
        {id === 'open_happy' && (
          <path d="M9 6H27C26 16 10 16 9 6Z" fill={accent} fillOpacity="0.25" stroke="currentColor" strokeWidth="1.8" />
        )}
        {id === 'neutral' && <line x1="11" y1="10" x2="25" y2="10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        {id === 'smirk' && <path d="M10 11C15 12 22 10 26 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        {id === 'sad' && <path d="M10 14C14 8 22 8 26 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
        {id === 'angry' && <path d="M10 13L18 9L26 13Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />}
        {(id === 'surprised' || id === 'comic_o') && (
          <ellipse cx="18" cy="10" rx="4" ry={id === 'comic_o' ? 5.5 : 4.2} fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.8" />
        )}
      </svg>
    );
  }

  if (kind === 'hair') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none" aria-hidden="true">
        <circle cx="18" cy="20" r="8.5" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.4" />
        {id === 'bald' && <path d="M13 13C15 11.5 17 11.5 19 12" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />}
        {id === 'short_crop' && <path d="M9.5 18C9.5 10 26.5 10 26.5 18C23 15 13 15 9.5 18Z" fill="currentColor" />}
        {id === 'side_part' && <path d="M9 19C9 10 27 10 27 18C22 14 15 12 11 19Z" fill="currentColor" />}
        {id === 'spiky' && <path d="M9 18L11 9L15 13L18 6L21 13L25 9L27 18Z" fill="currentColor" />}
        {id === 'bob' && <path d="M8 25C8 10 28 10 28 25L25 25C25 16 11 16 11 25Z" fill="currentColor" />}
        {id === 'long_straight' && <path d="M8 31C8 10 28 10 28 31L24.5 31C24.5 16 11.5 16 11.5 31Z" fill="currentColor" />}
        {id === 'long_curly' && <path d="M8 30C6 25 10 22 8 17C6 12 11 9 14 11C17 7 22 8 23 11C28 9 31 14 28 18C30 23 26 25 28 30C24 27 22 29 20 26C18 29 15 27 14 25C12 28 9 27 8 30Z" fill="currentColor" />}
        {id === 'short_curly' && <path d="M9 20C7 16 10 13 12 14C13 9 18 9 19 12C24 9 28 13 26 17C29 20 25 23 23 21C20 24 16 22 15 20C12 23 9 22 9 20Z" fill="currentColor" />}
        {id === 'single_braid' && (
          <>
            <path d="M11 16C11 9 25 9 25 16Z" fill="currentColor" />
            <line x1="18" y1="16" x2="18" y2="31" stroke="currentColor" strokeWidth="3" strokeDasharray="3 1.5" strokeLinecap="round" />
          </>
        )}
        {id === 'pixie' && <path d="M9 19L11 11L15 14L18 7L22 13L27 10L27 19C22 15 14 14 9 19Z" fill="currentColor" />}
        {id === 'lob' && <path d="M8 25C8 11 28 11 28 25L25 25C25 17 11 17 11 25Z" fill="currentColor" />}
        {id === 'shag' && <path d="M8 24L10 14L13 17L15 9L19 15L23 10L26 17L29 23L25 21L22 26L18 22L14 27L11 22Z" fill="currentColor" />}
        {id === 'wolf_cut' && <path d="M8 27L10 15L14 18L17 8L21 16L25 11L28 18L30 27L26 24L23 29L19 24L15 29L12 23Z" fill="currentColor" />}
        {id === 'buzz_cut' && <path d="M10 18C10 11 26 11 26 18C22 15 14 15 10 18Z" fill="currentColor" fillOpacity="0.75" />}
        {id === 'quiff' && <path d="M9 19C10 10 18 7 27 11C24 8 17 9 14 12C17 10 21 11 23 14C18 13 13 15 9 19Z" fill="currentColor" />}
        {id === 'fauxhawk' && <path d="M10 20C10 13 14 11 18 11C22 11 26 13 26 20L22 17L18 20L14 17Z" fill="currentColor" />}
        {id === 'cornrows' && <path d="M10 18C10 10 26 10 26 18Z" fill="currentColor" />}
        {id === 'locs' && <path d="M10 18C10 10 26 10 26 18Z" fill="currentColor" />}
        {id === 'space_buns' && <><circle cx="9" cy="8" r="4.5" fill="currentColor" /><circle cx="27" cy="8" r="4.5" fill="currentColor" /><path d="M10 19C10 12 26 12 26 19Z" fill="currentColor" /></>}
        {id === 'half_updo' && <><circle cx="18" cy="8" r="4.5" fill="currentColor" /><path d="M9 28C9 12 27 12 27 28L24 28C24 17 12 17 12 28Z" fill="currentColor" /></>}
        {id === 'wavy_shoulder' && <path d="M7.5 28C8.5 10 27.5 10 28.5 28C26 26 24.5 28 24 25C23 16 13 16 12 25C11.5 28 9.5 26 7.5 28Z" fill="currentColor" />}
        {id === 'curly_afro' && (
          <>
            <circle cx="18" cy="13" r="6" fill="currentColor" />
            <circle cx="11" cy="16" r="5" fill="currentColor" />
            <circle cx="25" cy="16" r="5" fill="currentColor" />
          </>
        )}
        {id === 'ponytail' && (
          <>
            <path d="M10 18C10 10 26 10 26 18Z" fill="currentColor" />
            <path d="M25 14C30 14 31 22 28 28" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          </>
        )}
        {id === 'high_bun' && (
          <>
            <circle cx="18" cy="8.5" r="4.5" fill="currentColor" />
            <path d="M10 18C10 11 26 11 26 18Z" fill="currentColor" />
          </>
        )}
        {id === 'twin_buns' && (
          <>
            <circle cx="10" cy="10" r="4" fill="currentColor" />
            <circle cx="26" cy="10" r="4" fill="currentColor" />
            <path d="M10 18C10 11 26 11 26 18Z" fill="currentColor" />
          </>
        )}
        {id === 'braids' && (
          <>
            <path d="M10 18C10 10 26 10 26 18Z" fill="currentColor" />
            <line x1="10" y1="18" x2="9" y2="30" stroke="currentColor" strokeWidth="3" strokeDasharray="3 1.5" strokeLinecap="round" />
            <line x1="26" y1="18" x2="27" y2="30" stroke="currentColor" strokeWidth="3" strokeDasharray="3 1.5" strokeLinecap="round" />
          </>
        )}
        {id === 'mohawk' && <rect x="15.5" y="5" width="5" height="10" rx="2" fill="currentColor" />}
        {id === 'pompadour' && <path d="M10 17C10 8 25 6 27 14C22 14 14 14 10 17Z" fill="currentColor" />}
        {id === 'undercut' && <path d="M11 16C11 9 25 9 25 15Z" fill="currentColor" />}
      </svg>
    );
  }

  if (kind === 'top') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none" aria-hidden="true">
        {id === 'tank' ? (
          <path d="M13 8L15 12H21L23 8H26V29H10V8H13Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        ) : id === 'coat' || id === 'tunic' ? (
          <path d="M12 7H24L30 13L27 17L24 14V31H12V14L9 17L6 13L12 7Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        ) : id === 'jacket' || id === 'vest' ? (
          <>
            <path d="M12 8H24L29 14L26 18L24 16V29H12V16L10 18L7 14L12 8Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
            <line x1="18" y1="10" x2="18" y2="29" stroke="currentColor" strokeWidth="1.5" />
          </>
        ) : id === 'hoodie' ? (
          <>
            <path d="M12 9H24L30 15L27 19L24 16V29H12V16L9 19L6 15L12 9Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
            <path d="M13 9C14 5.5 22 5.5 23 9" stroke="currentColor" strokeWidth="1.5" />
            <rect x="14" y="21" width="8" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
          </>
        ) : (
          <path d="M12 8H24L30 14L27 18L24 15V29H12V15L9 18L6 14L12 8Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        )}
      </svg>
    );
  }

  if (kind === 'bottom') {
    const isSkirt = id.includes('skirt');
    const isShort = id === 'shorts';
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none" aria-hidden="true">
        {isSkirt ? (
          <path
            d={id === 'skirt_short' ? 'M12 8H24L28 22H8L12 8Z' : 'M12 7H24L29 30H7L12 7Z'}
            stroke="currentColor"
            strokeWidth="1.6"
            fill={accent}
            fillOpacity="0.16"
          />
        ) : isShort ? (
          <path d="M11 8H25L27 21H20L18 16L16 21H9L11 8Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        ) : (
          <path d="M11 7H25L26 30H20L18 17L16 30H10L11 7Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        )}
      </svg>
    );
  }

  if (kind === 'shoe') {
    return (
      <svg viewBox="0 0 36 28" className="w-7 h-5" fill="none" aria-hidden="true">
        {id === 'barefoot' ? (
          <path d="M10 18C12 13 24 13 27 19C25 22 12 22 10 18Z" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
        ) : id === 'boots' || id === 'combat_boots' || id === 'high_tops' ? (
          <path d="M9 5H17V15L27 17V22H9V5Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        ) : (
          <path d="M8 12H16L20 15L28 17V22H8V12Z" stroke="currentColor" strokeWidth="1.6" fill={accent} fillOpacity="0.16" />
        )}
      </svg>
    );
  }

  if (kind === 'pattern') {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 rounded-sm" fill="none" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="2" fill={accent} fillOpacity="0.18" stroke="currentColor" strokeOpacity="0.3" />
        {id === 'stripes_h' && (
          <>
            <line x1="2" y1="8" x2="26" y2="8" stroke="currentColor" strokeWidth="2.2" />
            <line x1="2" y1="15" x2="26" y2="15" stroke="currentColor" strokeWidth="2.2" />
            <line x1="2" y1="22" x2="26" y2="22" stroke="currentColor" strokeWidth="2.2" />
          </>
        )}
        {id === 'stripes_v' && (
          <>
            <line x1="8" y1="2" x2="8" y2="26" stroke="currentColor" strokeWidth="2.2" />
            <line x1="15" y1="2" x2="15" y2="26" stroke="currentColor" strokeWidth="2.2" />
            <line x1="22" y1="2" x2="22" y2="26" stroke="currentColor" strokeWidth="2.2" />
          </>
        )}
        {id === 'plaid' && (
          <>
            <line x1="9" y1="2" x2="9" y2="26" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
            <line x1="19" y1="2" x2="19" y2="26" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
            <line x1="2" y1="9" x2="26" y2="9" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
            <line x1="2" y1="19" x2="26" y2="19" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
          </>
        )}
        {id === 'dots' && (
          <>
            <circle cx="8" cy="8" r="2.2" fill="currentColor" />
            <circle cx="20" cy="8" r="2.2" fill="currentColor" />
            <circle cx="14" cy="15" r="2.2" fill="currentColor" />
            <circle cx="8" cy="21" r="2.2" fill="currentColor" />
            <circle cx="20" cy="21" r="2.2" fill="currentColor" />
          </>
        )}
        {id === 'emblem' && <polygon points="14,6 21,14 14,22 7,14" fill="currentColor" fillOpacity="0.65" />}
        {id === 'denim' && (
          <>
            <line x1="2" y1="10" x2="10" y2="2" stroke="currentColor" strokeOpacity="0.45" />
            <line x1="2" y1="20" x2="20" y2="2" stroke="currentColor" strokeOpacity="0.45" />
            <line x1="8" y1="26" x2="26" y2="8" stroke="currentColor" strokeOpacity="0.45" />
          </>
        )}
        {id === 'camo' && (
          <>
            <ellipse cx="9" cy="10" rx="5" ry="3.5" fill="currentColor" fillOpacity="0.45" />
            <ellipse cx="19" cy="18" rx="6" ry="4" fill="currentColor" fillOpacity="0.6" />
          </>
        )}
      </svg>
    );
  }

  // Generic crisp glyph for eyebrows / accessories
  return (
    <svg viewBox="0 0 28 20" className="w-6 h-4" fill="none" aria-hidden="true">
      {kind === 'eyebrow' ? (
        <path
          d={
            id === 'arched'
              ? 'M4 13Q14 4 24 13'
              : id === 'angry'
              ? 'M4 7L24 14'
              : id === 'worried'
              ? 'M4 14L24 7'
              : 'M4 11Q14 8 24 11'
          }
          stroke="currentColor"
          strokeWidth={id === 'thick' ? '3.4' : id === 'thin' ? '1.3' : '2.2'}
          strokeLinecap="round"
        />
      ) : (
        <rect x="6" y="4" width="16" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" fill={accent} fillOpacity="0.14" />
      )}
    </svg>
  );
};
