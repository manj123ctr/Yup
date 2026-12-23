import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Linking, Pressable, StyleSheet, Text, useColorScheme, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Ionicons from '@expo/vector-icons/Ionicons';
import { WebView } from 'react-native-webview';
import { decideLoad } from './src/navigation';
import { pageScript } from './src/pageScript';

const SITE = 'https://www.instagram.com';
const TABS = [
  { label: 'Messages', icon: 'chatbubble-outline', path: '/direct/inbox/', match: /^\/direct\// },
  { label: 'Stories & create', icon: 'add-circle-outline', path: '/', match: /^\/($|stories\/|create\/)/ },
  { label: 'Notifications', icon: 'heart-outline', path: '/notifications/', match: /^\/notifications\// },
];

const pathOf = (url) => /^https?:\/\/[^/]+([^?#]*)/.exec(url)?.[1] || '/';

export default function App() {
  const dark = useColorScheme() === 'dark';
  const colors = dark
    ? { bg: '#000', line: '#262626', text: '#f5f5f5', dim: '#a8a8a8' }
    : { bg: '#fff', line: '#dbdbdb', text: '#111', dim: '#6b6b6b' };
  const web = useRef(null);
  const canGoBack = useRef(false);
  const [path, setPath] = useState(TABS[0].path);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  const onShouldStart = useCallback(({ url, isTopFrame }) => {
    const decision = decideLoad(url, isTopFrame);
    if (decision === 'external') Linking.openURL(url).catch(() => {});
    return decision === 'allow';
  }, []);

  const go = (target) =>
    web.current?.injectJavaScript(`location.assign(${JSON.stringify(SITE + target)}); true;`);

  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg }]}>
        <WebView
          ref={web}
          style={[styles.fill, { backgroundColor: colors.bg }]}
          source={{ uri: SITE + TABS[0].path }}
          injectedJavaScriptBeforeContentLoaded={pageScript}
          // Second chance on Android, where the early injection can be skipped. Safe to run twice.
          injectedJavaScript={pageScript}
          // Send every link through onShouldStart, so instagram:// can't open the real app.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={onShouldStart}
          setSupportMultipleWindows={false}
          onNavigationStateChange={(nav) => {
            canGoBack.current = nav.canGoBack;
            setPath(pathOf(nav.url));
          }}
          onContentProcessDidTerminate={() => web.current?.reload()}
          onRenderProcessGone={() => web.current?.reload()}
          sharedCookiesEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          allowsFullscreenVideo
          allowsBackForwardNavigationGestures
          startInLoadingState
          renderLoading={() => (
            <View style={[styles.cover, { backgroundColor: colors.bg }]}><ActivityIndicator /></View>
          )}
          renderError={() => (
            <View style={[styles.cover, { backgroundColor: colors.bg }]}>
              <Text style={[styles.message, { color: colors.text }]}>
                Couldn't reach Instagram. Check your connection.
              </Text>
              <Pressable accessibilityRole="button" onPress={() => web.current?.reload()} style={styles.retry}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          )}
        />
        <View style={[styles.bar, { borderTopColor: colors.line }]}>
          {TABS.map((tab) => {
            const active = tab.match.test(path);
            const color = active ? colors.text : colors.dim;
            return (
              <Pressable
                key={tab.path}
                style={styles.tab}
                onPress={() => go(tab.path)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons name={active ? tab.icon.replace('-outline', '') : tab.icon} size={24} color={color} />
                <Text style={[styles.label, { color }]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { fontSize: 16, textAlign: 'center', marginBottom: 16 },
  retry: { backgroundColor: '#0a66c2', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
  retryText: { color: '#fff', fontWeight: '600' },
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8, minHeight: 48 },
  label: { fontSize: 11, marginTop: 2 },
});
