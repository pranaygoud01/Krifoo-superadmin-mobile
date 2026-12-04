import { Buffer } from 'buffer';
import { PrinterTransport, TransportResult } from './transport.types';
import { getSunmiModule, isSunmiAvailable, printSunmiOrderReceipt } from '../../sunmi-printer.service';
import { getActiveReceiptTemplate, ReceiptTemplate } from '../../receipt-customization.service';
import { SUNMI_DOC_MARKER, SunmiDocPayload } from '../encoders/sunmi-command-encoder';
import { alignInColumns, capacityFor, logoMaxDots, wrapText } from '../encoders/text-utils';

export type SunmiJobMode = 'receipt' | 'drawer';

/** Sunmi `updatePrinterState()` codes → human readable faults. */
const SUNMI_FAULTS: Record<number, string> = {
  3: 'Printer communication error. Restart the Sunmi device.',
  4: 'Printer is out of paper.',
  5: 'Printer is overheated. Wait a moment and try again.',
  6: 'Printer cover is open.',
  7: 'Paper cutter error.',
  9: 'Black mark not detected (check paper type).',
  505: 'No printer detected on this device.',
  507: 'Printer firmware update failed.',
};

/**
 * Sunmi built-in printer.
 * Receipts arrive as a document (SunmiCommandEncoder) and are printed with Sunmi's own API, laid
 * out in the same columns as the ESC/POS output so the receipt matches the template. Raw ESC/POS
 * via `sendRAWData` is still accepted for callers that send bytes, but on some Sunmi firmware it
 * feeds the paper without drawing anything.
 */
export class SunmiTransport implements PrinterTransport {
  constructor(
    private orderContext?: any,
    private configContext?: any,
    private templateContext?: ReceiptTemplate,
    private mode: SunmiJobMode = 'receipt'
  ) {}

  async isAvailable(): Promise<boolean> {
    return isSunmiAvailable();
  }

  async send(payload: Uint8Array | string): Promise<TransportResult> {
    if (!(await isSunmiAvailable())) {
      return { ok: false, kind: 'unreachable', detail: 'The Sunmi built-in printer is not available on this device.' };
    }
    const sunmi = getSunmiModule();
    if (!sunmi) {
      return { ok: false, kind: 'unreachable', detail: 'Sunmi printer service is not linked in this build.' };
    }

    try {
      // 1. Check printer status first so paper-out / cover-open are reported instead of hidden
      if (typeof sunmi.updatePrinterState === 'function') {
        try {
          const state = Number(await sunmi.updatePrinterState());
          if (SUNMI_FAULTS[state]) {
            return { ok: false, kind: 'printer_error', detail: SUNMI_FAULTS[state] };
          }
        } catch {
          // Status not supported on this model — continue
        }
      }

      // 2. Cash drawer
      if (this.mode === 'drawer' && typeof sunmi.openDrawer === 'function') {
        await sunmi.openDrawer();
        return { ok: true, rawResponse: 'sunmi_drawer_opened' };
      }

      // 3. Receipt document → Sunmi print API (what the device's own test page uses)
      if (typeof payload === 'string' && payload.startsWith(SUNMI_DOC_MARKER)) {
        const data = JSON.parse(payload.slice(SUNMI_DOC_MARKER.length)) as SunmiDocPayload;
        printWithSunmiApi(sunmi, data);
        return { ok: true, rawResponse: 'sunmi_api_printed' };
      }

      // 4. Raw ESC/POS bytes (callers that send bytes directly)
      if (typeof sunmi.sendRAWData === 'function') {
        const bytes = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
        if (!bytes.length) return { ok: true, rawResponse: 'sunmi_empty_payload' };
        await sunmi.sendRAWData(Buffer.from(bytes).toString('base64'));
        return { ok: true, rawResponse: 'sunmi_raw_sent' };
      }

      // 5. Legacy SDK fallback (no raw data support)
      if (this.mode === 'receipt' && this.orderContext) {
        const restId =
          typeof this.orderContext?.restaurantId === 'object'
            ? this.orderContext.restaurantId?._id
            : this.orderContext?.restaurantId || this.orderContext?.restaurant;
        const template = this.templateContext || (await getActiveReceiptTemplate(restId ? String(restId) : undefined));
        const printed = await printSunmiOrderReceipt(this.orderContext, template, this.configContext);
        return printed
          ? { ok: true, rawResponse: 'sunmi_legacy_print' }
          : { ok: false, kind: 'protocol_error', detail: 'The Sunmi printer did not accept the receipt.' };
      }

      return {
        ok: false,
        kind: 'protocol_error',
        detail: 'This Sunmi printer SDK cannot print this document. Please update the app.',
      };
    } catch (err: any) {
      return { ok: false, kind: 'protocol_error', detail: err?.message || 'Sunmi print failed' };
    }
  }
}

/** Printable width in dots of the Sunmi head for each paper width. */
const SUNMI_DOTS = { '58mm': 384, '80mm': 576 } as const;
const ALIGN = { left: 0, center: 1, right: 2 } as const;

/**
 * Prints a receipt document with Sunmi's API inside one print transaction.
 * Text is wrapped and column-aligned exactly like the ESC/POS encoder (same column counts), and the
 * Sunmi font size is chosen so that many characters fit the line (Sunmi's font is half-width for
 * Latin text: char width = fontSize / 2 dots), so item names and prices line up as on other printers.
 */
function printWithSunmiApi(sunmi: any, { paperWidth, offsetDots, doc }: SunmiDocPayload) {
  const has = (name: string) => typeof sunmi[name] === 'function';
  const dots = SUNMI_DOTS[paperWidth] || 384;
  const fontSizeFor = (capacity: number) => Math.max(16, Math.floor((dots / Math.max(1, capacity)) * 2));
  const indentFor = (fontSize: number) => ' '.repeat(Math.max(0, Math.round(offsetDots / (fontSize / 2))));
  const align = (a?: 'left' | 'center' | 'right') => has('setAlignment') && sunmi.setAlignment(ALIGN[a || 'left']);

  if (has('printerInit')) sunmi.printerInit();
  const buffered = has('enterPrinterBuffer') && has('exitPrinterBuffer');
  if (buffered) sunmi.enterPrinterBuffer(true);

  try {
    for (const cmd of doc) {
      switch (cmd.type) {
        case 'text': {
          const font = cmd.size === 'small' ? 'fontB' : cmd.font;
          const capacity = capacityFor(paperWidth, font, cmd.size);
          const fontSize = fontSizeFor(capacity);
          align('left');
          if (has('setFontSize')) sunmi.setFontSize(fontSize);
          if (has('setFontWeight')) sunmi.setFontWeight(Boolean(cmd.bold) || cmd.size === 'tall');
          const indent = indentFor(fontSize);
          const lines = wrapText(cmd.value, capacity);
          for (const line of lines.length ? lines : ['']) {
            sunmi.printerText(indent + alignInColumns(line, capacity, cmd.align) + '\n');
          }
          break;
        }
        case 'line': {
          const capacity = capacityFor(paperWidth, cmd.font, 'normal');
          const fontSize = fontSizeFor(capacity);
          align('left');
          if (has('setFontSize')) sunmi.setFontSize(fontSize);
          if (has('setFontWeight')) sunmi.setFontWeight(false);
          sunmi.printerText(indentFor(fontSize) + (cmd.char || '-').charAt(0).repeat(capacity) + '\n');
          break;
        }
        case 'feed':
          if (has('lineWrap')) sunmi.lineWrap(Math.max(1, Math.min(10, cmd.lines || 1)));
          break;
        case 'image': {
          if (!cmd.data || !has('printBitmap')) break;
          align(cmd.align || 'center');
          sunmi.printBitmap(cmd.data, logoMaxDots(paperWidth).width);
          sunmi.printerText('\n');
          align('left');
          break;
        }
        case 'qr': {
          if (!cmd.data || !has('printQRCode')) break;
          align('center');
          sunmi.printQRCode(cmd.data, paperWidth === '58mm' ? 5 : 6, 1); // error correction M
          if (cmd.label) {
            if (has('setFontSize')) sunmi.setFontSize(fontSizeFor(capacityFor(paperWidth, 'fontA', 'normal')));
            sunmi.printerText(cmd.label + '\n');
          }
          align('left');
          break;
        }
        case 'barcode': {
          if (!cmd.data || !has('printBarCode')) break;
          align('center');
          sunmi.printBarCode(cmd.data, 8, 80, 2, 2); // CODE128, height 80, width 2, text below
          sunmi.printerText('\n');
          align('left');
          break;
        }
        case 'cut':
          if (has('cutPaper')) sunmi.cutPaper(); // ignored on models without a cutter
          break;
        case 'drawer':
          if (has('openDrawer')) sunmi.openDrawer();
          break;
        case 'spacing':
        default:
          break;
      }
    }
  } finally {
    if (buffered) sunmi.exitPrinterBuffer(true); // print the whole receipt as one job
  }
}
