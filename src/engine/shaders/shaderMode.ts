import { ShaderId } from '../../types/character';

export function shaderIdToMode(id: ShaderId): number {
  switch (id) {
    case 'toon':
      return 1;
    case 'cel':
      return 2;
    case 'unlit':
      return 3;
    case 'pixelart':
      return 4;
    case 'retro_ps1':
      return 5;
    case 'retro_n64':
      return 6;
    case 'hand_painted':
      return 7;
    case 'clay':
      return 8;
    case 'matcap':
      return 9;
    case 'outline':
      return 10;
    default:
      return 0;
  }
}
