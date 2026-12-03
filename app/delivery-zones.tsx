import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { Map as MapIcon, MapPin, Hash, Search, X, Plus, ClipboardList, CircleCheck, CircleX, CircleHelp, Truck, ChevronDown, ChevronUp, Trash2 } from 'lucide-react-native';
import { ScreenHeader } from '../components/ScreenHeader';
import { ConfirmModal } from '../components/ConfirmModal';
import { Colors } from '../constants/colors';
import { useToast } from '../context/ToastContext';
import { KEYBOARD_BEHAVIOR } from '../utils/keyboard';
import { locationService } from '../services/location.service';
import {
  deliveryZonesService,
  classifyPostcode,
  describePostcode,
  smartSplitPostcodes,
  type DeliveryZones,
  type ZoneCheckResult,
  type ZoneMode,
} from '../services/delivery-zones.service';
import {
  ErrorView,
  Field,
  FormFrame,
  FormSection,
  HeaderPillButton,
  LoadingState,
  Notice,
  PrimaryButton,
  SAVE_BAR_SPACE,
  SaveBar,
  StepperField,
  formStyles,
  isEqualJSON,
  numberError,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';

/** Delivery distance as a bar: delivered | no delivery. Values in miles. */
function ZoneBar({ normal }: { normal: number }) {
  return (
    <View style={zb.wrap} accessibilityLabel={`Delivery up to ${normal} miles, no delivery beyond`}>
      <View style={zb.bar}>
        <View style={[zb.seg, zb.asap, { width: '80%' }]} />
        <View style={[zb.seg, zb.none, { flex: 1 }]} />
      </View>
      <View style={zb.legend}>
        <View style={zb.item}>
          <View style={[zb.dot, zb.asap]} />
          <Text style={zb.text}>{`Delivery up to ${normal} mi`}</Text>
        </View>
        <View style={zb.item}>
          <View style={[zb.dot, zb.none]} />
          <Text style={zb.text}>{`No delivery beyond ${normal} mi`}</Text>
        </View>
      </View>
    </View>
  );
}

const zb = StyleSheet.create({
  wrap: { marginBottom: 14 },
  bar: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', backgroundColor: Colors.cardSurface },
  seg: { height: '100%' },
  asap: { backgroundColor: Colors.success },
  none: { backgroundColor: Colors.cardBorder },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  text: { fontSize: 12, fontWeight: '600', color: Colors.textMuted },
});

/**
 * Delivery area ("delivery zones"): which addresses get Krifoo app delivery from this store.
 * Backend: GET/PUT /api/restaurants/delivery-zones, POST …/check (deliveryZoneController.js).
 * Edits are kept on screen until Save, so the address test can try unsaved choices.
 */

const MODES: { value: ZoneMode; title: string; line: string }[] = [
  { value: 'RADIUS', title: 'Distance only', line: 'Any address within your delivery distance.' },
  { value: 'POSTCODE', title: 'Postcodes only', line: 'Only postcodes on your list, however far away.' },
  { value: 'RADIUS_OR_POSTCODE', title: 'Distance or postcode', line: 'Within your distance, plus listed postcodes further away.' },
  { value: 'RADIUS_AND_POSTCODE', title: 'Distance and postcode', line: 'Only listed postcodes that are also within your distance.' },
];

type Form = {
  mode: ZoneMode;
  normal: string;
  postcodes: string[]; // codes, upper case, no spaces
};

const fmt = (n: number) => (n ? String(n) : '0');
const toForm = (z: DeliveryZones): Form => ({
  mode: z.mode,
  normal: fmt(z.normalDeliveryDistance || z.effective.defaultNormalDeliveryDistance),
  postcodes: z.postcodes.map((p) => p.code),
});

const usesRadius = (m: ZoneMode) => m !== 'POSTCODE';
const usesPostcode = (m: ZoneMode) => m !== 'RADIUS';

export default function DeliveryZonesScreen() {
  const { showToast } = useToast();
  const { gutter, isTablet } = useFormLayout();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zones, setZones] = useState<DeliveryZones | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, any>>({});

  // Postcode editing
  const [entry, setEntry] = useState('');
  const [addReport, setAddReport] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  // Address test
  const [testQuery, setTestQuery] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<(ZoneCheckResult & { label?: string }) | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const dirty = Boolean(form && saved && !isEqualJSON(form, saved));
  useUnsavedChangesGuard(dirty);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await deliveryZonesService.getZones();
      if (res.success && res.data) {
        const f = toForm(res.data);
        setZones(res.data);
        setForm(f);
        setSaved(f);
      } else {
        setLoadError(res.message || 'Delivery zones could not be loaded.');
      }
    } catch (e: any) {
      setLoadError(e?.message || 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const errors = useMemo(() => {
    const e: Record<string, string | undefined> = {};
    if (!form) return e;
    if (usesRadius(form.mode)) {
      e.normal = numberError(form.normal, 0.5, 50);
    }
    if (form.mode === 'POSTCODE' && form.postcodes.length === 0) {
      e.postcodes = 'Add at least one postcode: in postcode-only mode no address would get delivery.';
    }
    (Object.keys(e) as string[]).forEach((k) => e[k] === undefined && delete e[k]);
    return e;
  }, [form]);
  const errorCount = Object.keys(errors).length;

  const entries = useMemo(() => (form ? form.postcodes.map(classifyPostcode) : []), [form]);
  const shown = useMemo(() => {
    const q = search.trim().toUpperCase().replace(/\s+/g, '');
    return q ? entries.filter((e) => e.code.includes(q)) : entries;
  }, [entries, search]);
  const legacyInvalid = entries.filter((e) => e.type === 'INVALID').length;

  if (loading || !form) {
    return (
      <View style={formStyles.screen}>
        <ScreenHeader title="Delivery area" subtitle="Who can get delivery from the Krifoo app" />
        {loadError ? <ErrorView message={loadError} onRetry={load} /> : <LoadingState label="Loading delivery zones…" />}
      </View>
    );
  }

  const update = (patch: Partial<Form>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
    setTestResult(null);
  };

  const addCodes = (texts: string[]) => {
    const existing = new Set(form.postcodes);
    const added: string[] = [];
    const invalid: string[] = [];
    const duplicates: string[] = [];
    for (const t of texts) {
      const e = classifyPostcode(t);
      if (e.type === 'INVALID') invalid.push(t);
      else if (existing.has(e.code)) duplicates.push(e.display);
      else {
        existing.add(e.code);
        added.push(e.code);
      }
    }
    if (added.length) update({ postcodes: [...form.postcodes, ...added] });
    return { added, invalid, duplicates };
  };

  /** Adds everything in the box (one postcode or a pasted list) and says what happened. */
  const onAdd = () => {
    const parts = smartSplitPostcodes(entry);
    if (!parts.length) return;
    const { added, invalid, duplicates } = addCodes(parts);
    const bits = [
      added.length ? `Added ${added.length === 1 ? classifyPostcode(added[0]).display : `${added.length} postcodes`}.` : null,
      duplicates.length ? `${duplicates.slice(0, 3).join(', ')}${duplicates.length > 3 ? '…' : ''} already on the list.` : null,
      invalid.length ? `Not a UK postcode: ${invalid.slice(0, 5).join(', ')}${invalid.length > 5 ? '…' : ''}.` : null,
    ].filter(Boolean);
    setAddReport({ tone: invalid.length ? (added.length ? 'warning' : 'danger') : added.length ? 'success' : 'warning', text: bits.join(' ') });
    // Keep only what couldn't be added, so it can be corrected
    setEntry(invalid.join(', '));
  };

  const removeCode = (code: string) => {
    update({ postcodes: form.postcodes.filter((c) => c !== code) });
    setAddReport(null);
  };

  // Live preview of what the box will add
  const preview = smartSplitPostcodes(entry).map(classifyPostcode);
  const previewOne = preview.length === 1 ? preview[0] : null;
  const addableCount = preview.filter((p) => p.type !== 'INVALID').length;

  const save = async () => {
    if (errorCount) {
      showToast({ title: 'Check highlighted fields', message: Object.values(errors)[0] || 'Some values need fixing.', type: 'error' });
      return;
    }
    setSaving(true);
    setServerErrors({});
    try {
      const res = await deliveryZonesService.saveZones({
        mode: form.mode,
        ...(usesRadius(form.mode)
          ? { normalDeliveryDistance: Number(form.normal) }
          : {}),
        postcodes: form.postcodes,
      });
      if (res.success && res.data) {
        const f = toForm(res.data);
        setZones(res.data);
        setForm(f);
        setSaved(f);
        showToast({ title: 'Delivery zones saved', message: 'New orders use these zones.', type: 'success' });
      } else {
        setServerErrors(res.errors || {});
        showToast({ title: 'Save failed', message: res.message || 'Could not save delivery zones.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Save failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    const q = testQuery.trim();
    if (!q) return;
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      const asPostcode = classifyPostcode(q);
      const found = await locationService.searchAddress(q);
      const match = found.success ? found.data[0] : undefined;
      const postcode = match?.postalCode || (asPostcode.type === 'FULL' ? asPostcode.display : undefined);
      const res = await deliveryZonesService.checkAddress({
        postcode,
        lat: match?.lat,
        lng: match?.lon,
        mode: form.mode,
        postcodes: form.postcodes,
      });
      if (res.success && res.data) setTestResult({ ...res.data, label: match?.label || postcode });
      else setTestError(res.message || 'Could not check this address.');
    } catch (e: any) {
      setTestError(e?.message || 'Could not reach the server.');
    } finally {
      setTesting(false);
    }
  };


  return (
    <KeyboardAvoidingView style={formStyles.screen} behavior={KEYBOARD_BEHAVIOR}>
      <ScreenHeader title="Delivery area" subtitle="Who can get delivery from the Krifoo app" />
      <ScrollView
        contentContainerStyle={[formStyles.scroll, { paddingHorizontal: gutter, paddingBottom: SAVE_BAR_SPACE }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FormFrame>
          <FormSection icon={MapIcon} title="Who gets delivery" description="Choose what decides whether an address can order delivery.">
            <View style={[styles.modes, isTablet && styles.modesGrid]} accessibilityRole="radiogroup">
              {MODES.map((m) => {
                const active = form.mode === m.value;
                return (
                  <TouchableOpacity
                    key={m.value}
                    style={[styles.modeCard, isTablet && styles.modeCardGrid, active && styles.modeCardActive]}
                    onPress={() => update({ mode: m.value })}
                    activeOpacity={0.85}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={[styles.radio, active && styles.radioActive]}>{active ? <View style={styles.radioDot} /> : null}</View>
                    <View style={styles.flex}>
                      <Text style={styles.modeTitle}>{m.title}</Text>
                      <Text style={styles.modeLine}>{m.line}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            {zones && !zones.modeIsSaved ? (
              <View style={{ marginTop: 12 }}>
                <Notice tone="info" title="Not saved yet">
                  {`The selected option is how delivery has worked for your store so far. Save to keep it, or pick another.`}
                </Notice>
              </View>
            ) : null}
          </FormSection>

          {usesRadius(form.mode) ? (
            <FormSection icon={MapPin} title="Delivery distance" description="Distance from your store by road (straight line if a route can’t be found).">
              {!errors.normal ? <ZoneBar normal={Number(form.normal)} /> : null}
              <StepperField
                label="Deliver up to"
                value={form.normal}
                onChange={(v) => update({ normal: v })}
                step={0.5}
                min={0.5}
                max={50}
                decimals={1}
                suffix="mi"
                presets={[2, 3, 5, 8]}
                formatPreset={(n) => `${n} mi`}
                hint="Krifoo’s delivery charges must also reach this far (see Delivery time & charges)."
                error={errors.normal || serverErrors.normalDeliveryDistance}
              />
            </FormSection>
          ) : null}

          {usesPostcode(form.mode) ? (
            <FormSection
              icon={Hash}
              title="Postcodes you deliver to"
              description="Add a full postcode for one street, or just the first part to cover a whole district (CB1) or area (CB)."
              right={<View style={styles.countPill}><Text style={styles.countText}>{form.postcodes.length}</Text></View>}
            >
              {errors.postcodes ? <Notice tone="danger">{errors.postcodes}</Notice> : null}
              {legacyInvalid ? (
                <Notice tone="warning">{`${legacyInvalid} saved entr${legacyInvalid === 1 ? 'y is' : 'ies are'} not a UK postcode. Remove ${legacyInvalid === 1 ? 'it' : 'them'} and add again.`}</Notice>
              ) : null}

              {/* One box for one postcode or a whole list */}
              <Field
                label="Add postcodes"
                value={entry}
                onChangeText={(t) => {
                  // Postcodes are capitals; some Android keyboards ignore autoCapitalize
                  setEntry(t.toUpperCase());
                  setAddReport(null);
                }}
                placeholder="e.g. CB1, CB2 3AA, CB4"
                autoCapitalize="characters"
                autoCorrect={false}
                multiline={pasteOpen}
                onSubmitEditing={pasteOpen ? undefined : onAdd}
                returnKeyType={pasteOpen ? 'default' : 'done'}
                containerStyle={{ marginBottom: 8 }}
              />
              {entry.trim() ? (
                <View style={styles.previewBox}>
                  {previewOne ? (
                    <Text style={[styles.previewText, previewOne.type === 'INVALID' && styles.previewBad]}>
                      <Text style={styles.previewStrong}>{previewOne.type === 'INVALID' ? entry.trim() : previewOne.display}</Text>
                      {`  ·  ${describePostcode(previewOne).long}`}
                    </Text>
                  ) : (
                    <Text style={styles.previewText}>
                      {`${preview.filter((p) => p.type !== 'INVALID').length} to add`}
                      {preview.some((p) => p.type === 'INVALID') ? `, ${preview.filter((p) => p.type === 'INVALID').length} not valid` : ''}
                    </Text>
                  )}
                </View>
              ) : null}
              <View style={styles.addRow}>
                <PrimaryButton
                  label={addableCount > 1 ? `Add ${addableCount} postcodes` : 'Add'}
                  icon={Plus}
                  onPress={onAdd}
                  disabled={!entry.trim() || preview.every((p) => p.type === 'INVALID')}
                  style={styles.flex}
                />
                <TouchableOpacity
                  style={styles.pasteToggle}
                  onPress={() => setPasteOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={pasteOpen ? 'Use a single line' : 'Paste a long list'}
                >
                  <ClipboardList size={16} color={Colors.primary} />
                  <Text style={styles.pasteText}>{pasteOpen ? 'Single line' : 'Paste a list'}</Text>
                  {pasteOpen ? <ChevronUp size={14} color={Colors.primary} /> : <ChevronDown size={14} color={Colors.primary} />}
                </TouchableOpacity>
              </View>
              {pasteOpen ? (
                <Text style={styles.pasteHint}>Paste from a spreadsheet or CSV. One per line or separated by commas; a “postcode” heading is ignored.</Text>
              ) : null}
              {addReport ? (
                <View style={{ marginTop: 10 }}>
                  <Notice tone={addReport.tone} icon={addReport.tone === 'success' ? CircleCheck : CircleHelp}>
                    {addReport.text}
                  </Notice>
                </View>
              ) : null}

              {/* The list */}
              <View style={styles.listHead}>
                <Text style={styles.listTitle}>{form.postcodes.length ? `On your list (${form.postcodes.length})` : 'On your list'}</Text>
                {form.postcodes.length > 5 ? (
                  <TouchableOpacity onPress={() => setConfirmClear(true)} accessibilityRole="button" style={styles.clearBtn}>
                    <Trash2 size={13} color={Colors.danger} />
                    <Text style={styles.clearText}>Remove all</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {form.postcodes.length > 12 ? (
                <Field
                  label="Find on your list"
                  value={search}
                  onChangeText={(t) => setSearch(t.toUpperCase())}
                  placeholder="e.g. CB1"
                  autoCapitalize="characters"
                  leading={<Search size={16} color={Colors.textSubtle} />}
                />
              ) : null}

              {shown.length === 0 ? (
                <View style={styles.emptyList}>
                  <Hash size={18} color={Colors.textSubtle} />
                  <Text style={styles.empty}>
                    {form.postcodes.length ? 'No postcodes match your search.' : 'No postcodes yet. Add the areas you deliver to above.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.chips}>
                  {shown.map((e) => {
                    const bad = e.type === 'INVALID';
                    return (
                      <View key={e.code} style={[styles.chip, bad && styles.chipBad]}>
                        <View>
                          <Text style={[styles.chipCode, bad && styles.chipCodeBad]}>{e.display || e.code}</Text>
                          <Text style={[styles.chipType, bad && styles.chipCodeBad]}>{describePostcode(e).short}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => removeCode(e.code)}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${e.display || e.code}`}
                        >
                          <X size={16} color={bad ? Colors.statusRejected.text : Colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </FormSection>
          ) : null}

          <FormSection icon={Search} title="Test an address" description="Checks the settings on this screen, including unsaved changes.">
            <Field
              label="Address or postcode"
              value={testQuery}
              onChangeText={(t) => {
                setTestQuery(t);
                setTestResult(null);
                setTestError(null);
              }}
              placeholder="e.g. 12 Mill Road, Cambridge or CB1 2AD"
              onSubmitEditing={runTest}
              returnKeyType="search"
            />
            <PrimaryButton label="Check" icon={Search} onPress={runTest} loading={testing} disabled={!testQuery.trim()} />
            {testError ? <Notice tone="danger">{testError}</Notice> : null}
            {testResult ? (
              <Notice
                tone={testResult.served === true ? 'success' : testResult.served === false ? 'danger' : 'warning'}
                icon={testResult.served === true ? CircleCheck : testResult.served === false ? CircleX : CircleHelp}
                title={testResult.served === true ? 'Delivers here' : testResult.served === false ? 'Not delivered' : 'Not enough to decide'}
              >
                {[
                  testResult.label ? `${testResult.label}.` : null,
                  testResult.reason,
                  testResult.distance !== null ? `${testResult.distance.toFixed(1)} mi away.` : null,
                  testResult.postcodeMatched !== null ? (testResult.postcodeMatched ? 'Postcode is on the list.' : 'Postcode is not on the list.') : null,
                  testResult.deliveryFee !== null ? `Delivery fee £${testResult.deliveryFee.toFixed(2)}.` : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </Notice>
            ) : null}
          </FormSection>

          <View style={styles.links}>
            <HeaderPillButton label="Delivery time & charges" icon={Truck} onPress={() => router.push('/delivery-settings')} />
          </View>
        </FormFrame>
      </ScrollView>

      <ConfirmModal
        visible={confirmClear}
        title="Remove all postcodes?"
        message={`All ${form.postcodes.length} postcodes will be taken off your list. Nothing changes until you save.`}
        confirmText="Remove all"
        cancelText="Keep them"
        isDestructive
        onConfirm={() => {
          setConfirmClear(false);
          update({ postcodes: [] });
          setAddReport(null);
        }}
        onClose={() => setConfirmClear(false)}
      />

      <SaveBar
        visible={dirty}
        saving={saving}
        errorCount={errorCount}
        onSave={save}
        onDiscard={() => {
          setForm(saved);
          setServerErrors({});
          setTestResult(null);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  modes: { gap: 10 },
  modesGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  modeCardGrid: { flexBasis: '48%', flexGrow: 1 },
  modeCard: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  modeCardActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.textSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  radioActive: { borderColor: Colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.primary },
  modeTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
  modeLine: { fontSize: 13, color: Colors.textMuted, marginTop: 2 },
  empty: { flex: 1, fontSize: 13, color: Colors.textSubtle },
  countPill: { minWidth: 28, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: Colors.primaryLight, alignItems: 'center' },
  countText: { fontSize: 12, fontWeight: '800', color: Colors.primary },
  previewBox: { marginBottom: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: Colors.cardSurface },
  previewText: { fontSize: 13, color: Colors.textMuted },
  previewStrong: { fontWeight: '800', color: Colors.text },
  previewBad: { color: Colors.danger },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pasteToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
  },
  pasteText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  pasteHint: { fontSize: 12, color: Colors.textSubtle, marginTop: 8 },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 10 },
  listTitle: { fontSize: 13, fontWeight: '800', color: Colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  clearText: { fontSize: 13, fontWeight: '700', color: Colors.danger },
  emptyList: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.cardBorder },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.background,
  },
  chipBad: { borderColor: '#FECACA', backgroundColor: Colors.statusRejected.bg },
  chipCode: { fontSize: 15, fontWeight: '800', color: Colors.text },
  chipCodeBad: { color: Colors.statusRejected.text },
  chipType: { fontSize: 11, fontWeight: '600', color: Colors.textMuted, marginTop: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4, marginBottom: 8 },
});
