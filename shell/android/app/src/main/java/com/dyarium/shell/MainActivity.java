package com.dyarium.shell;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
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

        // O dispatcher cobre o back classico e o preditivo do Android 13+.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                voltarNativo();
            }
        });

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
        //
        // O app carrega o bundle LOCAL. Carregar a URL remota aqui traria o
        // site (ou uma pagina de erro offline); em vez disso, reaplicamos o
        // codigo/estado do retorno na origem local, que le e troca no Worker.
        String local = null;
        if (getBridge() != null && getBridge().getAppUrl() != null) {
            Uri base = Uri.parse(getBridge().getAppUrl());
            Uri.Builder builder = base.buildUpon().clearQuery();
            Uri recebida = Uri.parse(url);
            if (recebida.getEncodedQuery() != null) {
                builder.encodedQuery(recebida.getEncodedQuery());
            }
            if (recebida.getEncodedFragment() != null) {
                builder.encodedFragment(recebida.getEncodedFragment());
            }
            local = builder.build().toString();
        }
        webView.loadUrl(local != null ? local : url);
    }

    /** Teclado virtual visivel? */
    private boolean tecladoAberto() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                android.view.WindowInsets insets = webView.getRootWindowInsets();
                // O insets e a fonte confiavel do IME: `isAcceptingText` continua
                // true depois que o teclado fecha enquanto o campo segue focado.
                return insets != null && insets.isVisible(android.view.WindowInsets.Type.ime());
            } catch (Exception ignored) {
                return false;
            }
        }
        InputMethodManager imm =
            (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        return imm != null && imm.isAcceptingText();
    }

    private void fecharTeclado() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        InputMethodManager imm =
            (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (webView != null && imm != null) {
            imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
            webView.clearFocus();
            webView.evaluateJavascript(
                "(function(){try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur()}catch(e){}})()",
                null);
        }
    }

    /**
     * Voltar do Android: com teclado aberto, fecha o teclado primeiro. Depois
     * o web decide: folha, menu, nota ou tela anterior fecham e respondem true;
     * so na tela inicial responde false e o app sai.
     */
    private void voltarNativo() {
        if (tecladoAberto()) {
            fecharTeclado();
            return;
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{return window.__dyariumBack ? window.__dyariumBack() : false}catch(e){return false}})()",
            value -> {
                if (!"true".equals(value)) {
                    finish();
                }
            });
    }

    private void avisarWeb(String funcao) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.evaluateJavascript(
            "(function(){try{window." + funcao + "&&window." + funcao + "()}catch(e){}})()",
            null);
    }

    @Override
    public void onResume() {
        super.onResume();
        // Check de auto-update ao retomar: 15 min de throttle; a primeira
        // execucao passa. O usuario instala uma vez, depois so notifica no app.
        DyariumUpdater.onResumeCheck(this);
        avisarWeb("__dyariumOnResume");
    }

    @Override
    public void onPause() {
        super.onPause();
        avisarWeb("__dyariumOnPause");
    }
}
