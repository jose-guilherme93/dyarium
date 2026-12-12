package com.dyarium.shell;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DyariumRecorderPlugin.class);
        super.onCreate(savedInstanceState);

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
    }

    @Override
    public void onResume() {
        super.onResume();
        // Check de auto-update ao retomar: 15 min de throttle; a primeira
        // execucao passa. O usuario instala uma vez, depois so notifica no app.
        DyariumUpdater.onResumeCheck(this);
    }
}
