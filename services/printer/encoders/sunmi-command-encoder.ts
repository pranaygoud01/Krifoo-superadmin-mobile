import { CommandEncoder } from './encoder.types';
import { ReceiptCommand } from '../receipt-document';
import { PosPrinterConfig, printOffsetDots } from '../../pos-config.service';

/** Prefix marking a payload as a receipt document for the Sunmi API renderer (not raw bytes). */
export const SUNMI_DOC_MARKER = 'sunmi-doc:';

export interface SunmiDocPayload {
  paperWidth: '58mm' | '80mm';
  offsetDots: number;
  doc: ReceiptCommand[];
}

/**
 * Sunmi built-in printer "encoder": instead of ESC/POS bytes it passes the receipt commands through
 * to SunmiTransport, which prints them with Sunmi's own print API (printerText, printBarCode,
 * printQRCode, printBitmap…), the same API the device's self-test page uses.
 *
 * Why: on some Sunmi models/firmware raw ESC/POS sent with sendRAWData is accepted and the paper
 * is fed, but nothing is drawn (a blank, full-length receipt), while the native API prints fine.
 */
export const SunmiCommandEncoder: CommandEncoder<string> = {
  contentType: 'application/x-sunmi-doc',

  encode(doc: ReceiptCommand[], config?: Partial<PosPrinterConfig>): string {
    const payload: SunmiDocPayload = {
      paperWidth: config?.paperWidth === '80mm' ? '80mm' : '58mm',
      offsetDots: printOffsetDots(config),
      doc,
    };
    return SUNMI_DOC_MARKER + JSON.stringify(payload);
  },
};
