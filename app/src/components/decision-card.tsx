import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { config, type CardAction } from '@/domain/config';
import { swipeAction } from '@/domain/swipe';
import { NO, YES } from '@/domain/types';
import { useOrganizationName } from '@/state/hooks';
import type { Item } from '@/state/store';
import { fromLine, replyLine, sender } from '@/ui/strings';
import { font, ON_TINT, tint, useTheme } from '@/ui/theme';

import { Icon, LinkedText, Sheet, Spot, T } from './base';

const LONG = 180;

function questionSize(d: Item, height: number) {
  const n = d.question.length;
  const size = d.kind === 'choice' ? (n > 90 ? 21 : 25) : n > 130 ? 23 : n > 75 ? 27 : 31;
  return height < 700 ? Math.min(size, 26) : size;
}

/** Una decisione alla volta: in alto chi la chiede, sotto la domanda. */
export function DecisionCard({
  d,
  me,
  onAnswer,
  onReply,
  onPass,
  onMore,
  next,
}: {
  d: Item;
  me: string;
  /** Restituisce false se la risposta non è partita: la schermata torna al suo posto. */
  onAnswer: (option: number) => Promise<boolean>;
  /** Risponde con un testo, al posto della scelta o insieme. */
  onReply: () => void;
  onPass: () => void;
  /** Segnala la richiesta o blocca chi l'ha mandata. */
  onMore: () => void;
  /** La prossima decisione: se ne vede solo il bordo, dietro. */
  next?: Item;
}) {
  const t = useTheme();
  const from = sender(d);
  const organization = useOrganizationName(d);
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [room, setRoom] = useState(0);
  const [content, setContent] = useState(0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const yesNo = d.kind === 'yes_no';
  // Se il testo non ci sta, trascinare in verticale lo scorre
  const scrolls = content > room + 1;
  const { right, left } = config.gestures;
  const up = scrolls ? null : config.gestures.up;

  const home = () => {
    x.set(withSpring(0));
    y.set(withSpring(0));
  };

  const answer = async (option: number) => {
    if (busy) return;
    setBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (!still) {
      const side = !yesNo ? 0 : (option === YES) === (right === 'yes') ? 1 : -1;
      if (side) x.set(withTiming(side * width * 1.3, { duration: 240 }));
      else y.set(withTiming(-height, { duration: 240 }));
    }
    const [ok] = await Promise.all([onAnswer(option), new Promise((r) => setTimeout(r, still ? 0 : 240))]);
    if (!ok) {
      home();
      setBusy(false);
    }
  };

  const run = (action: CardAction) => {
    if (action === 'yes') void answer(YES);
    else if (action === 'no') void answer(NO);
    else if (action === 'pass') {
      home();
      onPass();
    } else home();
  };

  const swipe = Gesture.Pan()
    .enabled(yesNo && !busy)
    .onUpdate((e) => {
      const vertical = up && e.translationY < 0 && -e.translationY > Math.abs(e.translationX);
      x.set(e.translationX);
      y.set(vertical ? e.translationY : e.translationY * 0.25);
    })
    .onEnd((e) => {
      scheduleOnRN(run, swipeAction(e, right, left, up));
    });
  const pan = scrolls ? swipe.activeOffsetX([-12, 12]).failOffsetY([-12, 12]) : swipe.minDistance(8);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { rotate: `${x.get() / 18}deg` }],
  }));
  // Mentre si trascina cresce il pulsante della risposta che si sta per dare e compare il timbro
  const towards = (action: CardAction) => {
    'worklet';
    const vertical = y.get() < 0 && -y.get() > Math.abs(x.get());
    if (vertical) return up === action ? Math.min(1, -y.get() / config.swipeDistance) : 0;
    const side = right === action ? 1 : left === action ? -1 : 0;
    return Math.min(1, Math.max(0, (side * x.get()) / config.swipeDistance));
  };
  const yesStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + towards('yes') * 0.18 }] }));
  const noStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + towards('no') * 0.18 }] }));
  const passStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + towards('pass') * 0.25 }] }));
  const yesStamp = useAnimatedStyle(() => ({ opacity: towards('yes') }));
  const noStamp = useAnimatedStyle(() => ({ opacity: towards('no') }));

  const size = questionSize(d, height);
  const long = d.context.length > LONG;
  const roomy = yesNo && height >= 700;
  const color = tint(from.id);
  const canReply = d.can.includes('reply');
  // Con quattro pulsanti lo spazio si stringe sui telefoni piccoli
  const gap = canReply ? Math.min(20, (width - 28 - 2 * 78 - 2 * 58) / 3) : 24;

  return (
    <>
      <View style={{ flex: 1 }}>
        {next && <View style={[s.card, s.under, { backgroundColor: t.card }]} />}
        <GestureDetector gesture={pan}>
          <Animated.View style={[s.card, s.shadow, { backgroundColor: t.card }, cardStyle]}>
            <View style={[s.head, { backgroundColor: color.bg, height: roomy ? height * 0.24 : organization ? 128 : 104 }]}>
              <View style={roomy ? s.spotBig : s.spotSmall}>
                <Spot who={from} size={roomy ? height * 0.23 : 84} />
              </View>
              <View style={[s.from, { maxWidth: roomy ? '62%' : '68%' }]}>
                <T v="bold" color={ON_TINT} numberOfLines={roomy ? undefined : 2} style={s.fromText}>{fromLine(d, me)}</T>
                {organization && <T v="small" color={ON_TINT} numberOfLines={1}>{organization}</T>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Segnala o blocca" onPress={onMore} style={s.menu}>
                <Icon name="more" size={24} width={3.4} color={ON_TINT} />
              </Pressable>
            </View>
            <ScrollView
              style={{ flex: 1 }}
              scrollEnabled={scrolls}
              onLayout={(e) => setRoom(e.nativeEvent.layout.height)}
              onContentSizeChange={(_, h) => setContent(h)}
              contentContainerStyle={s.body}
            >
              {d.edited && <T v="small" soft>Domanda modificata</T>}
              {d.edited?.reply && <T v="small" soft numberOfLines={3}>{replyLine(d, me)}</T>}
              <T v="title" style={{ fontSize: size, lineHeight: size * 1.16, letterSpacing: size * -0.025 }}>{d.question}</T>
              {d.context ? <LinkedText soft numberOfLines={long ? 4 : undefined} style={s.context}>{d.context}</LinkedText> : null}
              {long && (
                <Pressable accessibilityRole="button" onPress={() => setReading(true)} style={s.more}>
                  <T v="bold" style={s.underline}>Leggi tutto</T>
                </Pressable>
              )}
              {!yesNo && (
                <View style={s.options}>
                  {d.options.map((o, i) => {
                    const detail = [o.detail, o.recommended && `Consigliata da ${d.source}`].filter(Boolean).join('. ');
                    return (
                      <Pressable
                        key={i}
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => void answer(i)}
                        style={({ pressed }) => [
                          s.option,
                          { backgroundColor: t.fill, borderColor: o.recommended ? t.ink : t.fill },
                          pressed && s.pressed,
                        ]}
                      >
                        <T v="bold">{o.label}</T>
                        {detail ? <T v="small" soft>{detail}</T> : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>
            {yesNo && (
              <>
                <Stamp text="Sì" bg={t.yes} color={t.onAnswer} style={[right === 'yes' ? s.stampLeft : s.stampRight, yesStamp]} />
                <Stamp text="No" bg={t.no} color={t.onAnswer} style={[right === 'yes' ? s.stampRight : s.stampLeft, noStamp]} />
              </>
            )}
          </Animated.View>
        </GestureDetector>
      </View>
      <View style={[s.controls, { gap: yesNo ? gap : 10 }]}>
        {yesNo ? (
          <>
            <Animated.View style={noStyle}>
              <Round label="No" bg={t.no} onPress={() => run('no')} disabled={busy}>
                <Icon name="no" size={34} width={3} color={t.onAnswer} />
              </Round>
            </Animated.View>
            {canReply && (
              <Round label="Rispondi a parole" bg={t.card} size={58} onPress={onReply} disabled={busy}>
                <Icon name="edit" size={22} color={t.ink} />
              </Round>
            )}
            <Animated.View style={passStyle}>
              <Round label="Passa a un altro" bg={t.card} size={58} onPress={() => run('pass')} disabled={busy}>
                <Icon name="pass" size={22} color={t.ink} />
              </Round>
            </Animated.View>
            <Animated.View style={yesStyle}>
              <Round label="Sì" bg={t.yes} onPress={() => run('yes')} disabled={busy}>
                <Icon name="yes" size={36} width={3} color={t.onAnswer} />
              </Round>
            </Animated.View>
          </>
        ) : (
          <>
            {canReply && <Wide icon="edit" title="Scrivi" label="Rispondi a parole" onPress={onReply} disabled={busy} />}
            <Wide icon="pass" title={canReply ? 'Passa' : 'Passa a un altro'} label="Passa a un altro" onPress={() => run('pass')} disabled={busy} />
          </>
        )}
      </View>
      {reading && (
        <Sheet title={d.question} onClose={() => setReading(false)}>
          <LinkedText>{d.context}</LinkedText>
        </Sheet>
      )}
    </>
  );
}

function Stamp({ text, bg, color, style }: { text: string; bg: string; color: string; style: React.ComponentProps<typeof Animated.View>['style'] }) {
  return (
    <Animated.View pointerEvents="none" aria-hidden style={[s.stamp, { backgroundColor: bg }, style]}>
      <T allowFontScaling={false} color={color} style={s.stampText}>{text}</T>
    </Animated.View>
  );
}

function Wide({ icon, title, label, ...rest }: { icon: 'edit' | 'pass'; title: string; label: string; onPress: () => void; disabled: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [s.wide, { backgroundColor: t.card }, pressed && s.pressed]}
    >
      <Icon name={icon} size={20} color={t.ink} />
      <T v="bold">{title}</T>
    </Pressable>
  );
}

function Round({ label, bg, size = 78, children, ...rest }: { label: string; bg: string; size?: number; children: React.ReactNode; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [s.round, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }, pressed && s.pressed]}
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { flex: 1, borderRadius: 32, overflow: 'hidden' },
  shadow: { boxShadow: '0 8px 28px rgba(28, 27, 45, 0.12)' },
  under: { ...StyleSheet.absoluteFill, opacity: 0.6, transformOrigin: 'bottom', transform: [{ translateY: 10 }, { scale: 0.93 }] },
  head: { overflow: 'hidden', justifyContent: 'center' },
  from: { position: 'absolute', left: 22, top: 20 },
  fromText: { fontSize: 19, lineHeight: 25 },
  menu: { position: 'absolute', left: 10, bottom: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  spotBig: { position: 'absolute', right: -18, bottom: -34 },
  spotSmall: { position: 'absolute', right: 14, top: 10 },
  body: { flexGrow: 1, padding: 22, gap: 12 },
  context: { fontSize: 17, lineHeight: 24 },
  more: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  options: { flexGrow: 1, justifyContent: 'flex-end', gap: 8, marginHorizontal: -6, marginBottom: -6, paddingTop: 8 },
  option: { borderRadius: 22, borderWidth: 2, paddingHorizontal: 18, paddingVertical: 12, minHeight: 60, justifyContent: 'center' },
  stamp: { position: 'absolute', top: 90, borderRadius: 18, paddingHorizontal: 22, paddingVertical: 6 },
  stampText: { fontFamily: font.title, fontSize: 44, lineHeight: 54 },
  stampLeft: { left: 26, transform: [{ rotate: '-10deg' }] },
  stampRight: { right: 26, transform: [{ rotate: '10deg' }] },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', minHeight: 80, marginTop: 22, marginBottom: 6 },
  round: { alignItems: 'center', justifyContent: 'center' },
  wide: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: 28, paddingHorizontal: 24 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
});
