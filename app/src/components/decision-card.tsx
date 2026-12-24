import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { config, type CardAction } from '@/domain/config';
import { NO, YES } from '@/domain/types';
import type { Item } from '@/state/store';
import { fromLine, sender } from '@/ui/strings';
import { font, ON_TINT, ON_TINT_SOFT, tint, useTheme } from '@/ui/theme';

import { Avatar, Icon, LinkedText, Sheet, T } from './base';

const LONG = 180;
const STAMP = { yes: 'Sì', no: 'No', pass: 'Passa' };

function questionSize(d: Item, height: number) {
  const n = d.question.length;
  const size = d.kind === 'choice' ? (n > 90 ? 22 : 27) : n > 130 ? 24 : n > 75 ? 29 : 37;
  return height < 700 ? Math.min(size, 28) : size;
}

export function DecisionCard({
  d,
  me,
  next,
  onAnswer,
  onPass,
}: {
  d: Item;
  /** La prossima decisione: se ne vede solo la sagoma, dietro. */
  next?: Item;
  me: string;
  /** Restituisce false se la risposta non è partita: la carta torna al suo posto. */
  onAnswer: (option: number) => Promise<boolean>;
  onPass: () => void;
}) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const yesNo = d.kind === 'yes_no';
  const { right, left, up } = config.gestures;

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
      if (side) x.set(withTiming(side * width * 1.4, { duration: 240 }));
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

  const pan = Gesture.Pan()
    .enabled(yesNo && !busy)
    .minDistance(8)
    .onUpdate((e) => {
      const vertical = up && e.translationY < 0 && -e.translationY > Math.abs(e.translationX);
      x.set(e.translationX);
      y.set(vertical ? e.translationY : e.translationY * 0.25);
    })
    .onEnd((e) => {
      const ax = Math.abs(e.translationX);
      const vertical = e.translationY < 0 && -e.translationY > ax;
      const far = (dist: number, speed: number) =>
        dist > config.swipeDistance || (dist > 40 && speed > config.swipeVelocity);
      let action: CardAction = null;
      if (vertical) action = far(-e.translationY, -e.velocityY) ? up : null;
      else if (far(ax, e.velocityX * Math.sign(e.translationX))) action = e.translationX > 0 ? right : left;
      scheduleOnRN(run, action);
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { rotate: `${x.get() / 18}deg` }],
  }));
  const vertical = () => {
    'worklet';
    return y.get() < 0 && -y.get() > Math.abs(x.get());
  };
  const rightStyle = useAnimatedStyle(() => ({ opacity: vertical() ? 0 : Math.max(0, x.get() / 90) }));
  const leftStyle = useAnimatedStyle(() => ({ opacity: vertical() ? 0 : Math.max(0, -x.get() / 90) }));
  const upStyle = useAnimatedStyle(() => ({ opacity: vertical() ? -y.get() / 90 : 0 }));

  const size = questionSize(d, height);
  const question = (
    <T v="title" color={ON_TINT} style={{ fontSize: size, lineHeight: size * 1.12 }}>
      {d.question}
    </T>
  );
  const long = d.context.length > LONG;
  const context = d.context ? (
    <View>
      <LinkedText color={ON_TINT} numberOfLines={long ? 4 : undefined}>{d.context}</LinkedText>
      {long && (
        <Pressable accessibilityRole="button" onPress={() => setReading(true)} style={s.more}>
          <T v="bold" color={ON_TINT} style={s.underline}>Leggi tutto</T>
        </Pressable>
      )}
    </View>
  ) : null;
  const from = (
    <View style={yesNo && height >= 700 ? s.fromBig : s.from}>
      <Avatar who={sender(d)} size={yesNo && height >= 700 ? 88 : 48} color="#fff" />
      <T v="bold" color={ON_TINT} style={{ flexShrink: 1, fontSize: yesNo ? 18 : 16, lineHeight: 23 }}>{fromLine(d, me)}</T>
    </View>
  );

  return (
    <>
      <View style={{ flex: 1 }}>
        {next && <View style={[s.under, { backgroundColor: tint(next.requester.id) }]} />}
        <GestureDetector gesture={pan}>
        <Animated.View style={[s.card, { backgroundColor: tint(d.requester.id) }, cardStyle]}>
          {yesNo ? (
            <View style={s.body}>
              {from}
              <View style={{ flex: 1 }} />
              {question}
              {context}
            </View>
          ) : (
            <ScrollView contentContainerStyle={[s.body, { flexGrow: 1 }]} showsVerticalScrollIndicator={false}>
              {from}
              <View style={{ flexGrow: 1 }} />
              {question}
              {context}
              <View style={{ gap: 8 }}>
                {d.options.map((o, i) => {
                  const detail = [o.detail, o.recommended && `consigliata da ${d.source}`].filter(Boolean).join(', ');
                  return (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => void answer(i)}
                      style={({ pressed }) => [s.option, pressed && { opacity: 0.8 }]}
                    >
                      <T v="bold" color="#fff">{o.label}</T>
                      {detail ? <T v="small" color={ON_TINT_SOFT}>{detail}</T> : null}
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          )}
          {yesNo && (
            <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
              {right && <Stamp text={STAMP[right]} style={[s.stampRight, rightStyle]} bg={tint(d.requester.id)} />}
              {left && <Stamp text={STAMP[left]} style={[s.stampLeft, leftStyle]} bg={tint(d.requester.id)} />}
              {up && <Stamp text={STAMP[up]} style={[s.stampUp, upStyle]} bg={tint(d.requester.id)} />}
            </View>
          )}
        </Animated.View>
        </GestureDetector>
      </View>
      <View style={s.controls}>
        {yesNo ? (
          <>
            <Round label="No" bg={t.fill} onPress={() => run('no')} disabled={busy}>
              <Icon name="no" size={30} width={2.8} color={t.ink} />
            </Round>
            <Round label="Passa a un altro" bg={t.fill} size={54} onPress={() => run('pass')} disabled={busy}>
              <Icon name="pass" color={t.ink} />
            </Round>
            <Round label="Sì" bg={t.ink} onPress={() => run('yes')} disabled={busy}>
              <Icon name="yes" size={32} width={2.8} color={t.bg} />
            </Round>
          </>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => run('pass')}
            style={({ pressed }) => [s.passWide, { backgroundColor: t.fill, opacity: pressed ? 0.75 : 1 }]}
          >
            <T v="bold">Passa a un altro</T>
          </Pressable>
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

function Stamp({ text, style, bg }: { text: string; style: React.ComponentProps<typeof Animated.View>['style']; bg: string }) {
  return (
    <Animated.View style={[s.stamp, { backgroundColor: bg }, style]}>
      <T allowFontScaling={false} color={ON_TINT} style={{ fontFamily: font.title, fontSize: 40, lineHeight: 46 }}>{text}</T>
    </Animated.View>
  );
}

function Round({ label, bg, size = 68, children, ...rest }: { label: string; bg: string; size?: number; children: React.ReactNode; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [
        s.round,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, transform: [{ scale: pressed ? 0.93 : 1 }] },
      ]}
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { flex: 1, borderRadius: 30, overflow: 'hidden' },
  under: { ...StyleSheet.absoluteFill, borderRadius: 30, opacity: 0.55, transformOrigin: 'bottom', transform: [{ translateY: 9 }, { scale: 0.93 }] },
  body: { flex: 1, padding: 24, gap: 14 },
  from: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fromBig: { gap: 14, alignItems: 'flex-start' },
  option: { backgroundColor: ON_TINT, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52, justifyContent: 'center' },
  more: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  stamp: { position: 'absolute', borderWidth: 5, borderColor: ON_TINT, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 4 },
  stampRight: { left: 130, top: 44, transform: [{ rotate: '-12deg' }] },
  stampLeft: { right: 24, top: 44, transform: [{ rotate: '12deg' }] },
  stampUp: { bottom: 40, alignSelf: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 22, paddingTop: 14 },
  round: { alignItems: 'center', justifyContent: 'center' },
  passWide: { minHeight: 52, borderRadius: 26, paddingHorizontal: 24, justifyContent: 'center' },
});
