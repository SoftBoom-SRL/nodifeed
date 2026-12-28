import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { APP_NAME, SOURCE } from '@/domain/brand';
import { DEFAULT_SERVER } from '@/domain/server';
import licenses from '@/licenses.json';
import { useTheme } from '@/ui/theme';

import { Sheet, T } from './base';
import { Small } from './undo';

const PAGES = [
  ['Privacy', 'privacy'],
  ['Condizioni d’uso', 'terms'],
  ['Assistenza', 'support'],
] as const;

/** Le pagine le pubblica il server: chi ne installa uno proprio ha le sue. */
export function LegalLinks({ server = DEFAULT_SERVER, onLicenses }: { server?: string; onLicenses?: () => void }) {
  const t = useTheme();
  return (
    <View style={s.row}>
      {PAGES.map(([title, path]) => (
        <Small key={path} link title={title} color={t.soft} onPress={() => void Linking.openURL(`${server}/${path}`).catch(() => {})} />
      ))}
      {onLicenses && <Small title="Licenze" color={t.soft} onPress={onLicenses} />}
    </View>
  );
}

/** Le licenze delle librerie usate dall'app. Il file si rigenera con `npm run licenses`. */
export function LicensesSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Sheet title="Licenze" onClose={onClose}>
      <T soft>{APP_NAME} è open source, con licenza MPL 2.0.</T>
      <Small link title="Codice sorgente" color={t.ink} onPress={() => void Linking.openURL(SOURCE).catch(() => {})} />
      <T soft>L’app usa queste librerie open source.</T>
      {licenses.map((l, i) => (
        <View key={l.packages[0]}>
          <T v="small">{l.packages.join(', ')}</T>
          <Small title={open === i ? 'Chiudi' : 'Leggi la licenza'} color={t.ink} onPress={() => setOpen(open === i ? null : i)} />
          {open === i && <T v="small" soft>{l.text}</T>}
        </View>
      ))}
    </Sheet>
  );
}

const s = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' } });
