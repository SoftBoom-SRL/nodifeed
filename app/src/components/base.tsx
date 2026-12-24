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
  pass: 'M4 18c1-6 5-8 10-8h5M14 5l5 5-5 5',
  go: 'M9 5l7 7-7 7',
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
  bold: { fontFamily: font.bold, fontSize: 16, lineHeight: 21 },
  small: { fontFamily: font.body, fontSize: 14, lineHeight: 20 },
  title: { fontFamily: font.title, fontSize: 34, lineHeight: 38, letterSpacing: -0.7 },
  heading: { fontFamily: font.title, fontSize: 24, lineHeight: 28, letterSpacing: -0.4 },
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

export function Avatar({ who, size = 44, color }: { who: Ref; size?: number; color?: string }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[s.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? tint(who.id) }]}
    >
      <Text allowFontScaling={false} style={{ fontFamily: font.title, fontSize: size * 0.33, color: ON_TINT }}>
        {initials(who.name)}
      </Text>
    </View>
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
  const color = kind === 'main' ? t.bg : kind === 'danger' ? t.danger : t.ink;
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
          { borderColor: t.line, color: t.ink, backgroundColor: t.bg },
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
        <View accessibilityViewIsModal style={[s.sheet, { backgroundColor: t.bg }]}>
          <View style={s.sheetBar}>
            <T v="heading" style={{ flex: 1 }}>{title}</T>
            <Pressable accessibilityRole="button" accessibilityLabel="Chiudi" onPress={onClose} hitSlop={8} style={[s.close, s.center]}>
              <Icon name="no" size={22} color={t.ink} />
            </Pressable>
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
  button: { minHeight: 52, borderRadius: 26, paddingHorizontal: 22, paddingVertical: 10, justifyContent: 'center' },
  field: { minHeight: 52, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: font.body, fontSize: 16 },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#000a' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 24, borderTopRightRadius: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  sheetBar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 10, paddingTop: 14, paddingBottom: 6 },
  close: { width: 44, height: 44 },
});
