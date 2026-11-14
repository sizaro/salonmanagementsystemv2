import { useEffect, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";

import { brand } from "@/src/theme/brand";

type SalehishLoaderProps = { message?: string };

/** React Native adaptation of the web loader's orbit, halo, flame and wordmark. */
export function SalehishLoader({ message = "Preparing your workspace…" }: SalehishLoaderProps) {
  const [orbitProgress] = useState(() => new Animated.Value(0));
  const [pulseProgress] = useState(() => new Animated.Value(0));
  const [floatProgress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const orbit = Animated.loop(Animated.timing(orbitProgress, { toValue: 1, duration: 5500, useNativeDriver: true }));
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(pulseProgress, { toValue: 1, duration: 1100, useNativeDriver: true }),
      Animated.timing(pulseProgress, { toValue: 0, duration: 1100, useNativeDriver: true })
    ]));
    const float = Animated.loop(Animated.sequence([
      Animated.timing(floatProgress, { toValue: 1, duration: 1800, useNativeDriver: true }),
      Animated.timing(floatProgress, { toValue: 0, duration: 1800, useNativeDriver: true })
    ]));
    orbit.start(); pulse.start(); float.start();
    return () => { orbit.stop(); pulse.stop(); float.stop(); };
  }, [floatProgress, orbitProgress, pulseProgress]);

  return (
    <View accessibilityLabel="Salehish Beauty Parlour and Spa is loading" accessibilityRole="progressbar" style={styles.screen}>
      <View pointerEvents="none" style={[styles.ambient, styles.ambientOne]} />
      <View pointerEvents="none" style={[styles.ambient, styles.ambientTwo]} />
      <Animated.View pointerEvents="none" style={[styles.halo, { opacity: pulseProgress.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] }), transform: [{ scale: pulseProgress.interpolate({ inputRange: [0, 1], outputRange: [0.91, 1.08] }) }] }]} />
      <Animated.View pointerEvents="none" style={[styles.orbit, { transform: [{ rotate: orbitProgress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}><View style={styles.orbitDot} /></Animated.View>
      <Animated.View style={[styles.flame, { transform: [{ translateY: floatProgress.interpolate({ inputRange: [0, 1], outputRange: [5, -5] }) }, { scale: floatProgress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1.04] }) }] }]}>
        <View style={[styles.flameLayer, styles.flameOuter]} /><View style={[styles.flameLayer, styles.flameMiddle]} /><View style={[styles.flameLayer, styles.flameInner]} />
      </Animated.View>
      <View style={styles.words}><Text style={styles.name}>SALEHISH BEAUTY</Text><View style={styles.rule} /><Text style={styles.subtitle}>PARLOUR & SPA</Text></View>
      <Text style={styles.caption}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { alignItems: "center", backgroundColor: brand.blush, flex: 1, justifyContent: "center", overflow: "hidden", padding: 24 },
  ambient: { borderRadius: 999, opacity: 0.42, position: "absolute" },
  ambientOne: { backgroundColor: brand.rose, height: 340, left: -175, top: -65, width: 340 }, ambientTwo: { backgroundColor: "#d9bfd9", bottom: -120, height: 300, right: -120, width: 300 },
  halo: { backgroundColor: "rgba(179, 45, 113, 0.13)", borderColor: "rgba(179, 45, 113, 0.22)", borderWidth: 1, borderRadius: 999, height: 224, position: "absolute", width: 224 },
  orbit: { alignItems: "flex-start", borderColor: "rgba(109, 23, 73, 0.36)", borderRadius: 999, borderWidth: 1, height: 252, justifyContent: "center", paddingLeft: 12, position: "absolute", width: 252 }, orbitDot: { backgroundColor: brand.magenta, borderRadius: 8, height: 14, width: 14 },
  flame: { alignItems: "center", height: 128, justifyContent: "flex-end", marginBottom: 18, width: 88 }, flameLayer: { borderTopLeftRadius: 60, borderTopRightRadius: 60, bottom: 0, position: "absolute", transform: [{ rotate: "-8deg" }] }, flameOuter: { backgroundColor: brand.plum, height: 116, width: 72 }, flameMiddle: { backgroundColor: brand.magenta, height: 84, width: 51 }, flameInner: { backgroundColor: "#f4b9cd", height: 48, width: 28 },
  words: { alignItems: "center", gap: 8 }, name: { color: brand.plum, fontSize: 22, fontWeight: "900", letterSpacing: 2.2 }, rule: { backgroundColor: brand.magenta, height: 2, width: 76 }, subtitle: { color: brand.burgundy, fontSize: 11, fontWeight: "800", letterSpacing: 3.5 }, caption: { bottom: 64, color: brand.muted, fontSize: 14, letterSpacing: 0.2, position: "absolute" }
});
