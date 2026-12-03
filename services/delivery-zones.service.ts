import { apiRequest, type ApiResponse } from './api';

/**
 * Delivery zones (restaurant owner).
 * Backend: /api/restaurants/delivery-zones (see deliveryZoneController.js). Errors come back as { success: false, message, errors?: {field: msg} }.
 */

export type ZoneMode = 'RADIUS' | 'POSTCODE' | 'RADIUS_OR_POSTCODE' | 'RADIUS_AND_POSTCODE';
export type PostcodeType = 'FULL' | 'DISTRICT' | 'AREA' | 'INVALID';

export interface PostcodeEntry {
  code: string; // upper case, no spaces
  type: PostcodeType;
  display: string; // "CB1 2AD", "CB1", "CB"
}

export interface DeliveryZones {
  mode: ZoneMode;
  /** false = never saved; `mode` is what the restaurant has behaved as so far */
  modeIsSaved: boolean;
  /** 0 = not set (the default applies) */
  normalDeliveryDistance: number;
  maxDeliveryRadius: number | null;
  effective: {
    normalDeliveryDistance: number;
    defaultNormalDeliveryDistance: number;
  };
  postcodes: PostcodeEntry[];
}

export interface ZoneCheckResult {
  served: boolean | null;
  reason: string | null;
  mode: ZoneMode;
  distance: number | null;
  inRadius: boolean;
  postcodeMatched: boolean | null;
  deliveryFee: number | null;
  normalDeliveryDistance: number;
}

/** What Krifoo app customers pay (read-only; the super admin sets the tiers). */
export interface KrifooDeliveryCharges {
  tiers: { maxDistance: number; charge: number }[];
  /** true = no tiers set, Krifoo's built-in ones apply */
  isDefault: boolean;
  handlingCharge: number;
  minOrderValue: number;
  defaultDeliveryTime: number;
}

type Res<T> = Promise<ApiResponse<T> & { errors?: Record<string, any> }>;

export const deliveryZonesService = {
  getZones(): Res<DeliveryZones> {
    return apiRequest('/api/restaurants/delivery-zones');
  },
  saveZones(body: { mode?: ZoneMode; normalDeliveryDistance?: number; postcodes?: string[] }): Res<DeliveryZones> {
    return apiRequest('/api/restaurants/delivery-zones', { method: 'PUT', body });
  },
  addPostcodes(postcodes: string | string[]): Res<{ added: PostcodeEntry[]; duplicates: string[]; invalid: string[]; zones: DeliveryZones }> {
    return apiRequest('/api/restaurants/delivery-zones/postcodes', { method: 'POST', body: { postcodes } });
  },
  removePostcode(code: string): Res<DeliveryZones> {
    return apiRequest(`/api/restaurants/delivery-zones/postcodes/${encodeURIComponent(code)}`, { method: 'DELETE' });
  },
  /** Would this address get delivery? `mode` / `postcodes` test unsaved choices. */
  checkAddress(body: { postcode?: string; lat?: number; lng?: number; mode?: ZoneMode; postcodes?: string[] }): Res<ZoneCheckResult> {
    return apiRequest('/api/restaurants/delivery-zones/check', { method: 'POST', body });
  },

  getKrifooCharges(): Res<KrifooDeliveryCharges> {
    return apiRequest('/api/restaurants/delivery-charges');
  },

};

/** Client-side postcode classification, same rules as the backend (utils/deliveryZones.js). */
const UK_AREAS = new Set(
  ('AB AL B BA BB BD BH BL BN BR BS BT CA CB CF CH CM CO CR CT CV CW DA DD DE DG DH DL DN DT DY ' +
    'E EC EH EN EX FK FY G GL GU GY HA HD HG HP HR HS HU HX IG IM IP IV JE KA KT KW KY L LA LD LE LL LN LS LU ' +
    'M ME MK ML N NE NG NN NP NR NW OL OX PA PE PH PL PO PR RG RH RM S SA SE SG SK SL SM SN SO SP SR SS ST SW SY ' +
    'TA TD TF TN TQ TR TS TW UB W WA WC WD WF WN WR WS WV YO ZE').split(' ')
);

export function classifyPostcode(value: string): PostcodeEntry {
  const code = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const invalid: PostcodeEntry = { code, type: 'INVALID', display: String(value || '').trim() };
  if (!UK_AREAS.has((code.match(/^[A-Z]+/) || [''])[0])) return invalid;
  const full = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/.exec(code);
  if (full) return { code, type: 'FULL', display: `${full[1]} ${full[2]}` };
  if (/^[A-Z]{1,2}\d[A-Z\d]?$/.test(code)) return { code, type: 'DISTRICT', display: code };
  if (/^[A-Z]{1,2}$/.test(code)) return { code, type: 'AREA', display: code };
  return invalid;
}

/** Splits pasted text or CSV (commas, semicolons, new lines, tabs). Header-like words are ignored. */
export function splitPostcodeText(text: string): string[] {
  return String(text || '')
    .split(/[\n,;\t]+/)
    .map((p) => p.replace(/^"|"$/g, '').trim())
    .filter((p) => p && !/^post\s*code/i.test(p));
}

/**
 * Reads whatever the owner types or pastes into the one postcode box: commas, semicolons, new
 * lines, tabs or plain spaces between entries. A space inside a full postcode is kept together:
 * "CB1 CB2 3AA cb4" → ["CB1", "CB2 3AA", "CB4"].
 */
export function smartSplitPostcodes(text: string): string[] {
  const out: string[] = [];
  for (const chunk of splitPostcodeText(text)) {
    const words = chunk.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const next = words[i + 1];
      // "CB2" + "3AA" → one full postcode
      if (next && /^\d[A-Za-z]{2}$/.test(next) && classifyPostcode(`${words[i]}${next}`).type === 'FULL') {
        out.push(`${words[i]} ${next}`);
        i++;
      } else {
        out.push(words[i]);
      }
    }
  }
  return out;
}

/** Plain-English meaning of an entry, for the live preview and the list. */
export function describePostcode(entry: PostcodeEntry): { short: string; long: string } {
  switch (entry.type) {
    case 'FULL':
      return { short: 'One postcode', long: `Only ${entry.display}` };
    case 'DISTRICT':
      return { short: 'Whole district', long: `Every ${entry.display} postcode, e.g. ${entry.display} 1AA` };
    case 'AREA':
      return { short: 'Whole area', long: `Every postcode starting ${entry.display}, e.g. ${entry.display}1, ${entry.display}2…` };
    default:
      return { short: 'Not valid', long: 'Not a UK postcode. Remove it and add it again.' };
  }
}
