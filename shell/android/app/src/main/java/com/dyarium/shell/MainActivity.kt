package com.dyarium.shell

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.WindowInsets
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.app.ActivityCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(DyariumRecorderPlugin::class.java)
        super.onCreate(savedInstanceState)

        // Pedimos a notificacao uma vez: usada no progresso do auto-update e, na
        // Fase 2, nos lembretes. Sem ela (Android 13+) o sistema so esconde a
        // notificacao; o dialog de update ainda aparece (nao depende dela).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                4711,
            )
        }

        // O dashboard detecta o token "; wv)" no User-Agent e mostra um aviso
        // de "as notas podem se perder". No APK o armazenamento do WebView e o
        // do app, entao o web ja trata `isNativeApp()` como duravel e o UA fica
        // como o sistema entrega.

        // O dispatcher cobre o back classico e o preditivo do Android 13+.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                voltarNativo()
            }
        })

        // Retorno do login que chegou antes do bridge existir (app fechado).
        handleAuthReturn(intent)
    }

    override fun onNewIntent(novo: Intent) {
        super.onNewIntent(novo)
        intent = novo
        // O App Link do host do site entrega o retorno aqui com o app vivo.
        handleAuthReturn(novo)
    }

    /**
     * Quando o Custom Tab do Google devolve o redirect do site
     * (https://<host>/?code=...&state=...), o Android entrega essa URL ao app
     * via App Link. Carregar a URL no proprio WebView reativa o fluxo do web,
     * que le code/state e troca no Worker com o verifier guardado em
     * localStorage. Assim o app nao precisa de client Android nem de trocar o
     * Worker: o redirect continua https da mesma origem.
     */
    private fun handleAuthReturn(intent: Intent?) {
        val url = intent?.dataString ?: return
        // So o retorno de OAuth (code ou error). Qualquer outro App Link segue
        // para o roteamento normal do web na proxima iteracao.
        if (!url.contains("code=") && !url.contains("error=")) return
        val webView = bridge?.webView ?: return
        val appUrl = bridge?.appUrl ?: return
        val recebida = Uri.parse(url)
        val base = Uri.parse(appUrl)
        // O intent-filter so filtra intents IMPLICITAS. A activity e exported,
        // entao outro app pode mandar um intent explicito com qualquer host:
        // revalida aqui antes de repassar a query ao web.
        val host = recebida.host
        if (host == null || !host.equals(base.host, ignoreCase = true)) {
            Log.w("MainActivity", "App Link de host inesperado ignorado")
            return
        }
        // O app carrega o bundle LOCAL. Carregar a URL remota aqui traria o
        // site (ou uma pagina de erro offline); em vez disso, reaplicamos o
        // codigo/estado do retorno na origem local, que le e troca no Worker.
        val builder = base.buildUpon().clearQuery()
        recebida.encodedQuery?.let { builder.encodedQuery(it) }
        recebida.encodedFragment?.let { builder.encodedFragment(it) }
        webView.loadUrl(builder.build().toString())
    }

    /** Teclado virtual visivel? */
    private fun tecladoAberto(): Boolean {
        val webView = bridge?.webView ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return try {
                // O insets e a fonte confiavel do IME: `isAcceptingText` continua
                // true depois que o teclado fecha enquanto o campo segue focado.
                webView.rootWindowInsets?.isVisible(WindowInsets.Type.ime()) == true
            } catch (e: Exception) {
                false
            }
        }
        val imm = getSystemService(InputMethodManager::class.java)
        return imm?.isAcceptingText == true
    }

    private fun fecharTeclado() {
        val webView = bridge?.webView ?: return
        val imm = getSystemService(InputMethodManager::class.java) ?: return
        imm.hideSoftInputFromWindow(webView.windowToken, 0)
        webView.clearFocus()
        webView.evaluateJavascript(
            "(function(){try{if(document.activeElement&&document.activeElement.blur)document.activeElement.blur()}catch(e){}})()",
            null,
        )
    }

    /**
     * Voltar do Android: com teclado aberto, fecha o teclado primeiro. Depois
     * o web decide: folha, menu, nota ou tela anterior fecham e respondem true;
     * so na tela inicial responde false e o app sai.
     */
    private fun voltarNativo() {
        if (tecladoAberto()) {
            fecharTeclado()
            return
        }
        val webView = bridge?.webView
        if (webView == null) {
            finish()
            return
        }
        webView.evaluateJavascript(
            "(function(){try{return window.__dyariumBack ? window.__dyariumBack() : false}catch(e){return false}})()",
        ) { value ->
            if (value != "true") {
                finish()
            }
        }
    }

    private fun avisarWeb(funcao: String) {
        val webView = bridge?.webView ?: return
        webView.evaluateJavascript(
            "(function(){try{window.$funcao&&window.$funcao()}catch(e){}})()",
            null,
        )
    }

    override fun onResume() {
        super.onResume()
        // Check de auto-update ao retomar: 15 min de throttle; a primeira
        // execucao passa. O usuario instala uma vez, depois so notifica no app.
        DyariumUpdater.onResumeCheck(this)
        avisarWeb("__dyariumOnResume")
    }

    override fun onPause() {
        super.onPause()
        avisarWeb("__dyariumOnPause")
    }
}
