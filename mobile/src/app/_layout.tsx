import { Stack, useSegments } from 'expo-router';
import { setAudioModeAsync } from 'expo-audio';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { startPerfReport, useRenderCount } from '@/dev/perf';
import { stopForegroundTask } from '../../modules/foreground-task';
import { loadStoredActivities } from '@/services/activity';
import { registerUploadTask, registerBackupTaskFromPrefs } from '@/services/background';
import { runScheduledBackupIfDue } from '@/services/backupScheduler';
import { startDriveAutoSync } from '@/services/driveAutoSync';
import { configureNotifications } from '@/services/notifications';
import { LibraryProvider } from '@/state/LibraryContext';
import { PlaybackProvider } from '@/state/PlaybackContext';
import { RecordingProvider, useRecording } from '@/state/RecordingContext';
import { SettingsProvider } from '@/state/SettingsContext';
import { useWritingReminders } from '@/state/useWritingReminders';
import { initDiagnostics, setDiagnosticsRoute } from '@/services/diagnostics';
import { flushBootMarks, markBoot } from '@/services/trace';
import { useTheme, ThemeProvider } from '@/theme/ThemeContext';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Antes do primeiro render: sem DSN ou com a opcao desligada ele nao faz nada.
void initDiagnostics();

/**
 * Fontes do bundle. A Schibsted Grotesk e a familia da interface; a Inter
 * continua carregada porque e a opcao `system` do editor de notas, e a
 * Newsreader e a leitura longa dos livros. Carregar da rede deixaria o
 * primeiro frame com a fonte do sistema e trocaria o texto depois. A splash
 * so sai quando as fontes estao prontas (ou falharam, para nao prender o app
 * num build sem o arquivo).
 */
const FONT_SOURCES = {
  Inter_300Light: require('../../assets/fonts/Inter-Light.ttf'),
  Inter_400Regular: require('../../assets/fonts/Inter-Regular.ttf'),
  Inter_400Regular_Italic: require('../../assets/fonts/Inter-Italic.ttf'),
  Inter_500Medium: require('../../assets/fonts/Inter-Medium.ttf'),
  Inter_600SemiBold: require('../../assets/fonts/Inter-SemiBold.ttf'),
  Inter_700Bold: require('../../assets/fonts/Inter-Bold.ttf'),
  Inter_800ExtraBold: require('../../assets/fonts/Inter-ExtraBold.ttf'),
  // Familias do design: a chave e o proprio `fontFamily` dos tokens em
  // `src/theme/design.ts`, por isso o hifen.
  'SchibstedGrotesk-Medium': require('../../assets/fonts/SchibstedGrotesk-Medium.ttf'),
  'SchibstedGrotesk-SemiBold': require('../../assets/fonts/SchibstedGrotesk-SemiBold.ttf'),
  // Fonte do corpo dos livros (Newsreader, a mesma do dashboard). O texto do
  // capitulo em paginas usa esta familia; as outras opcoes do escritor ainda
  // nao viajam no bundle.
  Newsreader: require('../../assets/fonts/Newsreader-Regular.ttf'),
  'Newsreader-Italic': require('../../assets/fonts/Newsreader-Italic.ttf'),
  'Newsreader-SemiBold': require('../../assets/fonts/Newsreader-SemiBold.ttf'),
} as const;

/** Agenda os lembretes de escrita (precisa dos providers de biblioteca/config). */
function Reminders() {
  // Deter o microfone tem prioridade: analisar a biblioteca inteira durante o
  // prepare/gravacao era o que travava a tela de gravacao.
  const { active, starting } = useRecording();
  useWritingReminders(!active && !starting);
  return null;
}

/**
 * Marca a rota em todo evento e span. O travamento passa a chegar dizendo em
 * que tela aconteceu, sem mandar id de nota (o segmento dinamico vira `[id]`).
 */
function DiagnosticsRoute() {
  const segments = useSegments();
  useEffect(() => {
    setDiagnosticsRoute(segments.join('/'));
  }, [segments]);
  return null;
}

/**
 * Arvore que depende do tema. Fica dentro de `ThemeProvider` para o fundo da
 * janela, a barra de status e as telas acompanharem a troca.
 */
function ThemedRoot() {
  useRenderCount('ThemedRoot');
  const { colors, name } = useTheme();

  // Marcos da abertura: o diagnostico liga depois de ler a opcao salva, entao
  // o tempo ate o primeiro frame e medido aqui e enviado quando o SDK existe.
  useEffect(() => {
    markBoot('firstRender');
    flushBootMarks();
    const timers = [setTimeout(flushBootMarks, 1000), setTimeout(flushBootMarks, 4000)];
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    // Fundo da janela nativa: durante as transicoes e antes do primeiro frame
    // nao pode aparecer o branco padrao do sistema.
    void SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined);
  }, [colors.bg]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <LibraryProvider>
        <PlaybackProvider>
          <RecordingProvider>
            <Reminders />
            <DiagnosticsRoute />
            <StatusBar style={name === 'light' ? 'dark' : 'light'} />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.bg },
              }}
            >
              {/* Desliza pro lado (como antes), mas na variante rapida do Android
                  (`ios_from_right` = 150 ms); o `slide_from_*` e fixo em 300 ms. */}
              <Stack.Screen name="note/[id]" options={{ animation: 'ios_from_right' }} />
              <Stack.Screen name="perfil" options={{ animation: 'ios_from_right' }} />
              <Stack.Screen name="books/[id]" options={{ animation: 'ios_from_right' }} />
              <Stack.Screen name="transcript/[id]" options={{ animation: 'ios_from_right' }} />
              <Stack.Screen name="record" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="map" options={{ animation: 'slide_from_bottom' }} />
            </Stack>
          </RecordingProvider>
        </PlaybackProvider>
      </LibraryProvider>
    </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  useRenderCount('RootLayout');
  const [fontsLoaded, fontError] = useFonts(FONT_SOURCES);
  useEffect(() => {
    if (fontError) {
      console.warn('[dyarium] falha ao carregar a fonte do app');
    }
    if (fontsLoaded || fontError) {
      markBoot('fonts');
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontError, fontsLoaded]);
  useEffect(() => {
    // A tela nao espera o cofre (SecureStore): as preferencias chegam em
    // segundo plano e a interface continua util com os padroes enquanto isso.
    // Configura a sessao de audio cedo para o player nao falhar no Android.
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
    configureNotifications();
    startPerfReport();
    void registerUploadTask();
    void registerBackupTaskFromPrefs();
    // Historico do centro de atividade: o que rodou antes continua la, e o que
    // morreu no meio aparece como interrompido.
    void loadStoredActivities();
    // Se o processo anterior morreu no meio de uma transcricao, a notificacao
    // em primeiro plano fica presa para sempre. No boot nao ha transcricao
    // rodando: limpar aqui evita o aviso fantasma de "Transcrevendo nota".
    stopForegroundTask();
  }, []);

  // Backup "de meia-noite": roda no primeiro momento em que o app abre ou o
  // sistema acorda depois do limite (00:00 local). O SO nao garante hora
  // exata, entao so confere "ja passou do limite?".
  useEffect(() => {
    if (AppState.currentState === 'active') {
      void runScheduledBackupIfDue().catch(() => undefined);
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runScheduledBackupIfDue().catch(() => undefined);
    });
    return () => subscription.remove();
  }, []);

  // Drive: envio automatico com debounce depois de uma mudanca local, ao
  // voltar ao primeiro plano e a cada cinco minutos (que tambem aplica o
  // retrato remoto). Sessao vencida so mantem o banner; o cache local nunca e
  // apagado por aqui.
  useEffect(() => startDriveAutoSync(), []);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <ThemeProvider>
          <ThemedRoot />
        </ThemeProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
