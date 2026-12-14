package com.dyarium.shell;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DyariumRecorderPlugin.class);
        super.onCreate(savedInstanceState);

        // Pedimos a notificacao uma vez: usada no progresso do auto-update e, na
        // Fase 2, nos lembretes. Sem ela (Android 13+) o sistema so esconde a
        // notificacao; o dialog de update ainda aparece (nao depende dela).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this,
                new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4711);
        }

        // O dashboard detecta o token "; wv)" no User-Agent e, por isso, mostra
        // um aviso falso de "as notas podem se perder" e um botao "abrir no
        // navegador" (intent://). No Capacitor o armazenamento (OPFS/IndexedDB)
        // e tao persistente quanto num navegador, entao removemos o token para o
        // web nao cair nesse caminho de aviso.
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            String ua = webView.getSettings().getUserAgentString();
            if (ua != null && ua.contains("; wv)")) {
                webView.getSettings().setUserAgentString(ua.replace("; wv)", ""));
            }
        }

        // Retorno do login que chegou antes do bridge existir (app fechado).
        handleAuthReturn(getIntent());
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // O App Link do host do site entrega o retorno aqui com o app vivo.
        handleAuthReturn(intent);
    }

    /**
     * Quando o Custom Tab do Google devolve o redirect do site
     * (https://<host>/?code=...&state=...), o Android entrega essa URL ao app
     * via App Link. Carregar a URL no proprio WebView reativa o fluxo do web,
     * que le code/state e troca no Worker com o verifier guardado em
     * localStorage. Assim o app nao precisa de client Android nem de trocar o
     * Worker: o redirect continua https da mesma origem.
     */
    private void handleAuthReturn(Intent intent) {
        if (intent == null) return;
        String url = intent.getDataString();
        if (url == null) return;
        // So o retorno de OAuth (code ou error). Qualquer outro App Link segue
        // para o roteamento normal do web na proxima iteracao.
        if (!url.contains("code=") && !url.contains("error=")) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        // O intent-filter so deixa entrar link do host do servidor (regra 3 do
        // manifesto); nao precisamos revalidar aqui.
        webView.loadUrl(url);
    }

    /**
     * Voltar do Android: o web decide antes de a atividade fechar. Com folha,
     * menu ou nota abertos, `window.__dyariumBack()` fecha o que esta por cima
     * e responde true; sem nada para fechar, responde false e o app sai.
     */
    @Override
    public void onBackPressed() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{return window.__dyariumBack ? window.__dyariumBack() : false}catch(e){return false}})()",
            value -> {
                if (!"true".equals(value)) {
                    // Super qualificado: dentro da lambda, `super` e o da lambda.
                    MainActivity.super.onBackPressed();
                }
            });
    }

    @Override
    public void onResume() {
        super.onResume();
        // Check de auto-update ao retomar: 15 min de throttle; a primeira
        // execucao passa. O usuario instala uma vez, depois so notifica no app.
        DyariumUpdater.onResumeCheck(this);
    }
}
