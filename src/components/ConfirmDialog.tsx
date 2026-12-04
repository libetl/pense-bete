import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Focusable } from './Focusable';
import { C } from '../lib/theme';

/** Delay before the destructive button reacts, so a hurried double tap can't go straight through. */
const ARM_DELAY_MS = 500;
/** iOS can't present a modal while another one (e.g. the tile menu) is still being dismissed. */
const OPEN_DELAY_MS = Platform.OS === 'ios' ? 350 : 0;

type Request = { title: string; message: string; okLabel: string; resolve: (ok: boolean) => void };
type ConfirmFn = (title: string, message: string, okLabel?: string) => Promise<boolean>;

const Ctx = createContext<ConfirmFn | null>(null);

/** In-app confirmation dialog for destructive actions, identical on web, iOS and Android. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [req, setReq] = useState<Request | null>(null);
  const [armed, setArmed] = useState(false);
  const pending = useRef<Request | null>(null);

  const confirm = useCallback<ConfirmFn>((title, message, okLabel = 'Supprimer') =>
    new Promise<boolean>(resolve => {
      pending.current?.resolve(false); // a newer request cancels an unanswered one
      const r = { title, message, okLabel, resolve };
      pending.current = r;
      setTimeout(() => { setArmed(false); setReq(r); }, OPEN_DELAY_MS);
    }), []);

  useEffect(() => {
    if (!req) return;
    const t = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    return () => clearTimeout(t);
  }, [req]);

  const answer = (ok: boolean) => {
    req?.resolve(ok);
    pending.current = null;
    setReq(null);
  };

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Modal visible={!!req} transparent animationType="fade" onRequestClose={() => answer(false)}>
        <Pressable style={s.overlay} onPress={() => answer(false)} accessibilityLabel="Annuler" focusable={false}>
          <Pressable style={s.card} onPress={() => {}} accessibilityRole="alert" focusable={false}>
            <Text style={s.title}>⚠️ {req?.title}</Text>
            <Text style={s.message}>{req?.message}</Text>
            <View style={s.row}>
              {/* TV: focus starts on Cancel, so a stray OK press never confirms a deletion */}
              <Focusable style={[s.btn, s.cancel]} onPress={() => answer(false)} accessibilityRole="button" hasTVPreferredFocus>
                <Text style={s.cancelTxt}>Annuler</Text>
              </Focusable>
              <Focusable
                style={[s.btn, s.danger, !armed && { opacity: 0.5 }]}
                onPress={() => armed && answer(true)}
                disabled={!armed}
                accessibilityRole="button"
                accessibilityState={{ disabled: !armed }}
              >
                <Text style={s.dangerTxt}>{req?.okLabel}</Text>
              </Focusable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </Ctx.Provider>
  );
}

export function useConfirm() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return c;
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0009', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 20, width: '100%', maxWidth: 420, alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: C.text },
  message: { marginTop: 8, color: '#334155', lineHeight: 21 },
  row: { flexDirection: 'row', gap: 10, marginTop: 20 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1 },
  cancel: { backgroundColor: '#fff', borderColor: C.borderStrong },
  cancelTxt: { fontWeight: '700', color: C.text },
  danger: { backgroundColor: C.red, borderColor: C.red },
  dangerTxt: { fontWeight: '800', color: '#fff' },
});
