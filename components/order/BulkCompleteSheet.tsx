/**
 * Preview before completing several orders: what will change, order by order.
 * Nothing is sent from here: confirming starts the 5-second Undo window on the Orders screen.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CheckCircle2, Info, ArrowRight } from 'lucide-react-native';
import { BottomSheet } from '../ui/BottomSheet';
import { PrimaryButton } from '../settings/FormKit';
import { Colors } from '../../constants/colors';
import { UNDO_SECONDS } from '../../utils/bulkComplete';

export type BulkPreviewRow = {
  id: string;
  label: string; // "#A123"
  customer: string;
  amount: number;
  fromStatus: string; // "In kitchen"
  note?: string; // "Will be accepted", "Cash marked paid"
};

export function BulkCompleteSheet({
  visible,
  rows,
  summary,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  rows: BulkPreviewRow[];
  summary: { count: number; total: number; newOrders: number; cashToMarkPaid: number };
  onClose: () => void;
  onConfirm: () => void;
}) {
  const n = summary.count;
  return (
    <BottomSheet
      visible={visible}
      title={`Complete ${n} order${n === 1 ? '' : 's'}?`}
      subtitle={`£${summary.total.toFixed(2)} in total`}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <PrimaryButton label="Cancel" tone="secondary" onPress={onClose} style={[styles.footerBtn, styles.cancelBtn]} />
          <PrimaryButton
            label={`Complete ${n} order${n === 1 ? '' : 's'}`}
            icon={CheckCircle2}
            onPress={onConfirm}
            disabled={!n}
            style={[styles.footerBtn, styles.confirmBtn]}
          />
        </View>
      }
    >
      <View style={styles.notes}>
        {summary.newOrders ? (
          <Text style={styles.note}>{`• ${summary.newOrders} new order${summary.newOrders === 1 ? ' is' : 's are'} accepted and completed in one step.`}</Text>
        ) : null}
        {summary.cashToMarkPaid ? (
          <Text style={styles.note}>{`• ${summary.cashToMarkPaid} cash order${summary.cashToMarkPaid === 1 ? ' is' : 's are'} marked paid and the receipt emailed.`}</Text>
        ) : null}
        <View style={styles.undoHint}>
          <Info size={14} color={Colors.statusActive.text} />
          <Text style={styles.undoText}>{`You’ll have ${UNDO_SECONDS} seconds to undo before anything is saved.`}</Text>
        </View>
      </View>

      <View style={styles.list}>
        {rows.map((r, i) => (
          <View key={r.id} style={[styles.row, i < rows.length - 1 && styles.divider]}>
            <View style={styles.flex}>
              <Text style={styles.label} numberOfLines={1}>
                {r.label} <Text style={styles.customer}>· {r.customer}</Text>
              </Text>
              <View style={styles.statusLine}>
                <Text style={styles.from}>{r.fromStatus}</Text>
                <ArrowRight size={12} color={Colors.textSubtle} />
                <Text style={styles.to}>Completed</Text>
                {r.note ? <Text style={styles.rowNote}>· {r.note}</Text> : null}
              </View>
            </View>
            <Text style={styles.amount}>£{r.amount.toFixed(2)}</Text>
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The sheet's footer is itself a row: this row must fill it, or the buttons shrink to nothing
  footer: { flex: 1, flexDirection: 'row', gap: 10 },
  footerBtn: { height: 52, borderRadius: 14 },
  cancelBtn: { flex: 1 },
  confirmBtn: { flex: 2, backgroundColor: Colors.success },
  notes: { gap: 6, marginBottom: 12 },
  note: { fontSize: 13, color: Colors.text, lineHeight: 18 },
  undoHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    borderRadius: 10,
    backgroundColor: Colors.statusActive.bg,
    marginTop: 4,
  },
  undoText: { flex: 1, fontSize: 12, fontWeight: '600', color: Colors.statusActive.text },
  list: { borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  divider: { borderBottomWidth: 1, borderBottomColor: Colors.cardBorder },
  label: { fontSize: 14, fontWeight: '800', color: Colors.text },
  customer: { fontWeight: '500', color: Colors.textMuted },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, flexWrap: 'wrap' },
  from: { fontSize: 12, color: Colors.textMuted },
  to: { fontSize: 12, fontWeight: '700', color: Colors.success },
  rowNote: { fontSize: 12, color: Colors.textMuted },
  amount: { fontSize: 14, fontWeight: '800', color: Colors.text },
});
