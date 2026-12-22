package com.enosgomes.ludofaisca;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.security.SecureRandom;
import android.content.res.Configuration;
import android.graphics.Color;
import android.hardware.input.InputManager;
import android.os.Bundle;
import android.os.Vibrator;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Mostra o jogo em tela cheia e entrega a ele os controles (até 4) e o controle remoto. */
public class MainActivity extends Activity implements InputManager.InputDeviceListener, PhoneServer.Listener {
    /** Controles físicos ocupam as posições 0 a 7; celulares, 8 a 11. */
    private static final int MAX = 8;
    private PhoneServer phones;
    private WebView web;
    private InputManager input;
    private boolean ready;
    /** Cada posição guarda um controle; o mesmo controle volta sempre para a mesma posição. */
    private final String[] slot = new String[MAX];
    private final int[] slotDevice = {-1, -1, -1, -1};
    private final float[][] axes = new float[MAX][4];
    private final Object lock = new Object();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        input = (InputManager) getSystemService(Context.INPUT_SERVICE);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0, 0x45, 0x51));
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        UiModeManager ui = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        if (ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
            s.setUserAgentString(s.getUserAgentString() + " Android TV");
        web.addJavascriptInterface(new Bridge(), "AndroidTV");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                ready = true;
                for (int id : input.getInputDeviceIds()) connect(InputDevice.getDevice(id));
                if (phones != null) for (int i : phones.connectedSlots()) js("__tv.on(" + i + ",'phone')");
            }
        });
        setContentView(web);
        web.requestFocus();
        web.loadUrl("file:///android_asset/index.html");
        phones = new PhoneServer(asset("controle.html"), sessionKey(), this);
        phones.start();
    }

    /** Chave guardada no aparelho: o QR continua valendo depois que o app fecha. */
    private String sessionKey() {
        SharedPreferences p = getSharedPreferences("ludo", MODE_PRIVATE);
        String k = p.getString("chave", null);
        if (k == null) {
            byte[] b = new byte[9];
            new SecureRandom().nextBytes(b);
            k = PhoneServer.base64(b).replace('+', 'x').replace('/', 'y');
            p.edit().putString("chave", k).apply();
        }
        return k;
    }

    private byte[] asset(String name) {
        try {
            InputStream in = getAssets().open(name);
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
            in.close();
            return o.toByteArray();
        } catch (Exception e) {
            return "<h1>Erro ao abrir o controle</h1>".getBytes();
        }
    }

    // ---------- celulares (chamado pelas conexões, fora da tela) ----------
    private void ui(final String code) {
        runOnUiThread(new Runnable() { @Override public void run() { js(code); } });
    }
    @Override public void connected(int slot) { ui("__tv.on(" + slot + ",'phone')"); }
    @Override public void disconnected(int slot) { ui("__tv.off(" + slot + ")"); }
    @Override public void button(int slot, int b, boolean down) { ui("__tv.btn(" + slot + "," + b + "," + (down ? 1 : 0) + ")"); }

    private void js(String code) {
        if (ready && web != null) web.evaluateJavascript(code, null);
    }

    // ---------- controles ----------
    private static boolean isPad(InputDevice d) {
        if (d == null || d.isVirtual()) return false;
        int src = d.getSources();
        boolean game = (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        if (!game) return false;
        // Alguns controles remotos se apresentam como joystick: exige botão de ação e direcional de verdade.
        boolean[] has = d.hasKeys(KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_BUTTON_1);
        boolean stick = d.getMotionRange(MotionEvent.AXIS_X, InputDevice.SOURCE_JOYSTICK) != null
                || d.getMotionRange(MotionEvent.AXIS_HAT_X, InputDevice.SOURCE_JOYSTICK) != null;
        return (has[0] || has[1]) && stick;
    }

    /**
     * Cada aparelho conectado tem um id próprio. A "assinatura" (descriptor) pode ser igual em dois
     * controles do mesmo modelo, então ela só é usada para devolver a posição a um controle que voltou.
     */
    private int find(InputDevice d) {
        for (int i = 0; i < MAX; i++) if (slotDevice[i] == d.getId()) return i;
        for (int i = 0; i < MAX; i++) if (slotDevice[i] < 0 && d.getDescriptor().equals(slot[i])) return i;
        return -1;
    }

    private int connect(InputDevice d) {
        if (!isPad(d)) return -1;
        int i = find(d);
        for (int k = 0; k < MAX && i < 0; k++) if (slot[k] == null) i = k;
        for (int k = 0; k < MAX && i < 0; k++) if (slotDevice[k] < 0 && InputDevice.getDevice(slotDevice[k]) == null) i = k;
        if (i < 0) return -1;
        if (slotDevice[i] < 0) {
            slotDevice[i] = d.getId();
            js("__tv.on(" + i + ")");
        }
        slot[i] = d.getDescriptor();
        return i;
    }

    @Override public void onInputDeviceAdded(int id) { connect(InputDevice.getDevice(id)); }
    @Override public void onInputDeviceChanged(int id) { }
    @Override public void onInputDeviceRemoved(int id) {
        for (int i = 0; i < MAX; i++) if (slotDevice[i] == id) {
            slotDevice[i] = -1;
            axes[i] = new float[4];
            js("__tv.off(" + i + ")");
        }
    }

    /** Botão do Android para o número do botão no padrão dos navegadores. */
    private static int button(int key) {
        switch (key) {
            case KeyEvent.KEYCODE_BUTTON_A: case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_BUTTON_1: case KeyEvent.KEYCODE_BUTTON_3: return 0; // 1 e 3: USB genérico
            case KeyEvent.KEYCODE_BUTTON_B: case KeyEvent.KEYCODE_BUTTON_2: return 1;
            case KeyEvent.KEYCODE_BUTTON_X: case KeyEvent.KEYCODE_BUTTON_4: return 2;
            case KeyEvent.KEYCODE_BUTTON_Y: return 3;
            case KeyEvent.KEYCODE_BUTTON_L1: case KeyEvent.KEYCODE_BUTTON_5: return 4;
            case KeyEvent.KEYCODE_BUTTON_R1: case KeyEvent.KEYCODE_BUTTON_6: return 5;
            case KeyEvent.KEYCODE_BUTTON_L2: case KeyEvent.KEYCODE_BUTTON_7: return 6;
            case KeyEvent.KEYCODE_BUTTON_R2: case KeyEvent.KEYCODE_BUTTON_8: return 7;
            case KeyEvent.KEYCODE_BUTTON_SELECT: case KeyEvent.KEYCODE_BUTTON_9: return 8;
            case KeyEvent.KEYCODE_BUTTON_START: case KeyEvent.KEYCODE_BUTTON_10: case KeyEvent.KEYCODE_MENU: return 9;
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return 10;
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return 11;
            case KeyEvent.KEYCODE_DPAD_UP: return 12;
            case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
            case KeyEvent.KEYCODE_DPAD_LEFT: return 14;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
            default: return -1;
        }
    }

    /** Teclas do controle remoto e de teclados. */
    private static String remote(int key) {
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_UP: return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_BUTTON_SELECT: return "Enter";
            case KeyEvent.KEYCODE_ESCAPE:
            case KeyEvent.KEYCODE_MENU: case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "GoBack";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int key = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        InputDevice d = e.getDevice();
        // O Voltar é sempre o Voltar, mesmo em controles remotos que se apresentam como controle de jogo.
        if (key == KeyEvent.KEYCODE_BACK && ready) {
            if (down && e.getRepeatCount() == 0) js("__tv.key('GoBack',false)");
            return true;
        }
        if (isPad(d)) {
            int b = button(key);
            if (b >= 0) {
                int i = connect(d);
                if (i >= 0 && e.getRepeatCount() == 0) js("__tv.btn(" + i + "," + b + "," + (down ? 1 : 0) + ")");
                return true;
            }
            return super.dispatchKeyEvent(e);
        }
        String k = remote(key);
        if (k == null) return super.dispatchKeyEvent(e); // volume, letras do teclado etc.
        if (down) js("__tv.key('" + k + "'," + (e.getRepeatCount() > 0) + ")");
        return true;
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        InputDevice d = e.getDevice();
        boolean joy = (e.getSource() & InputDevice.SOURCE_CLASS_JOYSTICK) != 0;
        if (!joy || e.getAction() != MotionEvent.ACTION_MOVE || !isPad(d)) return super.dispatchGenericMotionEvent(e);
        int i = connect(d);
        if (i < 0) return true;
        float[] v = {snap(e.getAxisValue(MotionEvent.AXIS_X)), snap(e.getAxisValue(MotionEvent.AXIS_Y)),
                Math.round(e.getAxisValue(MotionEvent.AXIS_HAT_X)), Math.round(e.getAxisValue(MotionEvent.AXIS_HAT_Y))};
        float[] o = axes[i];
        if (v[0] != o[0] || v[1] != o[1]) js("__tv.stick(" + i + "," + v[0] + "," + v[1] + ")");
        if (v[2] != o[2]) { hat(i, 14, o[2] < 0, v[2] < 0); hat(i, 15, o[2] > 0, v[2] > 0); }
        if (v[3] != o[3]) { hat(i, 12, o[3] < 0, v[3] < 0); hat(i, 13, o[3] > 0, v[3] > 0); }
        axes[i] = v;
        return true;
    }

    /** O jogo só precisa saber para que lado está: evita mandar centenas de leituras por segundo. */
    private static float snap(float x) { return x > .6f ? 1 : x < -.6f ? -1 : 0; }

    private void hat(int i, int b, boolean was, boolean is) {
        if (was != is) js("__tv.btn(" + i + "," + b + "," + (is ? 1 : 0) + ")");
    }

    // ---------- o que o jogo pode pedir ao app ----------
    private class Bridge {
        @JavascriptInterface
        public void rumble(final int i, final int ms) {
            if (i >= PhoneServer.FIRST) { if (phones != null) phones.send(i, "v" + ms); return; }
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (i < 0 || i >= MAX || slotDevice[i] < 0) return;
                    InputDevice d = InputDevice.getDevice(slotDevice[i]);
                    if (d == null) return;
                    Vibrator v = d.getVibrator();
                    if (v != null && v.hasVibrator()) v.vibrate(Math.max(1, Math.min(1500, ms)));
                }
            });
        }

        @JavascriptInterface
        public String phoneUrl() { return phones == null ? "" : phones.url(); }

        @JavascriptInterface
        public void tell(int slot, String text) { if (phones != null) phones.send(slot, text); }

        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() { @Override public void run() { finishAndRemoveTask(); } });
        }
    }

    // ---------- ciclo de vida ----------
    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) immersive(); }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        input.registerInputDeviceListener(this, null);
        for (int i = 0; i < MAX; i++)
            if (slotDevice[i] >= 0 && InputDevice.getDevice(slotDevice[i]) == null) onInputDeviceRemoved(slotDevice[i]);
        for (int id : input.getInputDeviceIds()) connect(InputDevice.getDevice(id));
        immersive();
    }

    @Override protected void onPause() {
        input.unregisterInputDeviceListener(this);
        web.onPause();
        super.onPause();
    }

    /** Aparelhos que mandam o Voltar por outro caminho também abrem o menu do jogo. */
    @Override public void onBackPressed() {
        if (ready) js("__tv.key('GoBack',false)"); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        ready = false;
        if (phones != null) phones.stop();
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
