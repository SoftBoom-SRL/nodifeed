import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import type { Ref } from '@/domain/types';
import { initials } from '@/ui/strings';
import { font, ON_TINT, tint, useTheme } from '@/ui/theme';

export const icons = {
  yes: 'M4.5 12.5l5 5 10-11',
  no: 'M6 6l12 12M18 6L6 18',
  pass: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  deck: 'M8 4h9a2 2 0 0 1 2 2v12M5 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  edit: 'M4 20l1-5L16 4l4 4L9 19z',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  next: 'M9 5l7 7-7 7',
  history: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
};

export function Icon({ name, size = 24, color, width = 2.4 }: { name: keyof typeof icons; size?: number; color: string; width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={icons[name]} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const variants = {
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 23 },
  medium: { fontFamily: font.medium, fontSize: 16, lineHeight: 22 },
  bold: { fontFamily: font.bold, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: font.body, fontSize: 15, lineHeight: 21 },
  title: { fontFamily: font.title, fontSize: 34, lineHeight: 39, letterSpacing: -0.9 },
  heading: { fontFamily: font.title, fontSize: 24, lineHeight: 28, letterSpacing: -0.6 },
};

export function T({ v = 'body', color, soft, style, ...rest }: TextProps & { v?: keyof typeof variants; color?: string; soft?: boolean }) {
  const t = useTheme();
  const heading = v === 'title' || v === 'heading';
  return (
    <Text
      accessibilityRole={heading ? 'header' : undefined}
      maxFontSizeMultiplier={heading ? 1.4 : 1.8}
      {...rest}
      style={[variants[v], { color: color ?? (soft ? t.soft : t.ink) }, style]}
    />
  );
}

const LINK = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]}'»”’])/g;

/** Testo in cui gli indirizzi web si possono toccare. */
export function LinkedText({ children, ...rest }: Omit<React.ComponentProps<typeof T>, 'children'> & { children: string }) {
  return (
    <T {...rest}>
      {children.split(LINK).map((part, i) =>
        i % 2 ? (
          <Text key={i} accessibilityRole="link" style={s.link} onPress={() => void Linking.openURL(part).catch(() => {})}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </T>
  );
}

const SPOT = 'M50 3C72 4 92 20 96 44C99 64 84 84 62 94C50 100 38 97 26 88C10 77 2 62 4 42C6 18 26 2 50 3Z';

/** La macchia di colore di una persona, con le sue iniziali. */
export function Spot({ who, size, color, turn }: { who?: Ref; size: number; color?: string; turn?: number }) {
  const mine = tint(who?.id ?? '');
  return (
    <View aria-hidden style={[s.center, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${turn ?? mine.turn}deg` }] }]}>
        <Path d={SPOT} fill={color ?? mine.spot} />
      </Svg>
      {who && (
        <Text allowFontScaling={false} style={{ fontFamily: font.title, fontSize: size * 0.36, letterSpacing: size * -0.012, color: ON_TINT }}>
          {initials(who.name)}
        </Text>
      )}
    </View>
  );
}

export function IconButton({ name, label, ...rest }: { name: keyof typeof icons; label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [s.iconButton, s.center, { backgroundColor: t.fill, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name={name} size={22} color={t.ink} width={2.2} />
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  kind = 'main',
  busy,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'main' | 'soft' | 'text' | 'danger';
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const color = kind === 'main' ? t.card : kind === 'danger' ? t.danger : t.ink;
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        kind === 'main' && { backgroundColor: t.ink },
        kind === 'soft' && { backgroundColor: t.fill },
        { opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : <T v="bold" color={color} style={s.textCenter}>{title}</T>}
    </Pressable>
  );
}

export function Field({ label, hint, ...rest }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <T v="medium">{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.soft}
        maxFontSizeMultiplier={1.8}
        {...rest}
        style={[
          s.field,
          { color: t.ink, backgroundColor: t.card, borderColor: t.line },
          rest.multiline && { minHeight: 84, textAlignVertical: 'top' },
          rest.style,
        ]}
      />
      {hint ? <T v="small" soft>{hint}</T> : null}
    </View>
  );
}

/** Il foglio che sale dal basso. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={s.sheetWrap}>
        <Pressable accessibilityLabel="Chiudi" accessibilityRole="button" style={s.backdrop} onPress={onClose} />
        <View accessibilityViewIsModal style={[s.sheet, { backgroundColor: t.card }]}>
          <View style={s.sheetBar}>
            <T v="heading" style={{ flex: 1 }}>{title}</T>
            <IconButton name="no" label="Chiudi" onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottom + 20, gap: 14 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  textCenter: { textAlign: 'center' },
  link: { textDecorationLine: 'underline' },
  button: { minHeight: 58, borderRadius: 29, paddingHorizontal: 24, paddingVertical: 10, justifyContent: 'center' },
  field: { minHeight: 58, borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 14, fontFamily: font.medium, fontSize: 17 },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#000a' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 32, borderTopRightRadius: 32, width: '100%', maxWidth: 560, alignSelf: 'center' },
  sheetBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 24, paddingRight: 14, paddingTop: 16, paddingBottom: 12 },
  iconButton: { width: 48, height: 48, borderRadius: 24 },
});
