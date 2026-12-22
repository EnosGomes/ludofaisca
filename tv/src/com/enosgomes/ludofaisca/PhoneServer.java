package com.enosgomes.ludofaisca;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Servidor pequeno na rede de casa: entrega a página do controle ao celular
 * e recebe os botões por WebSocket. Não usa nada além do Java padrão.
 */
public class PhoneServer {
    public interface Listener {
        void connected(int slot);
        void disconnected(int slot);
        void button(int slot, int button, boolean down);
    }

    public static final int FIRST = 8, COUNT = 4;
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private final byte[] page;
    private final String key;
    private final Listener out;
    private ServerSocket server;
    private volatile boolean running;
    private int port;
    /** Cada celular guarda um código próprio: se a página recarregar, ele volta para a mesma posição. */
    private final Map<String, Integer> byToken = new HashMap<String, Integer>();
    private final Conn[] live = new Conn[COUNT];

    public PhoneServer(byte[] page, String key, Listener out) {
        this.page = page;
        this.key = key;
        this.out = out;
    }

    public synchronized void start() {
        if (running) return;
        for (int p = 8099; p < 8120 && server == null; p++) {
            try { server = new ServerSocket(p); port = p; } catch (IOException e) { server = null; }
        }
        if (server == null) return;
        running = true;
        Thread t = new Thread(new Runnable() {
            @Override public void run() { accept(); }
        }, "celular");
        t.setDaemon(true);
        t.start();
    }

    public synchronized void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (IOException ignored) { }
        server = null;
        for (Conn c : live) if (c != null) c.close();
    }

    /** Endereço para o QR Code, ou "" se a TV não está em nenhuma rede. */
    public String url() {
        if (server == null) return "";
        String ip = localIp();
        return ip == null ? "" : "http://" + ip + ":" + port + "/?k=" + key;
    }

    public int[] connectedSlots() {
        int n = 0;
        synchronized (live) { for (Conn c : live) if (c != null) n++; }
        int[] r = new int[n];
        synchronized (live) { int k = 0; for (int i = 0; i < COUNT; i++) if (live[i] != null && k < n) r[k++] = FIRST + i; }
        return r;
    }

    public void send(int slot, String text) {
        int i = slot - FIRST;
        if (i < 0 || i >= COUNT) return;
        Conn c;
        synchronized (live) { c = live[i]; }
        if (c != null) c.text(text);
    }

    static String localIp() {
        String best = null;
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isVirtual()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    String ip = a.getHostAddress();
                    boolean home = a.isSiteLocalAddress();
                    String name = n.getName();
                    boolean wifiOrCable = name.startsWith("wlan") || name.startsWith("eth");
                    if (home && wifiOrCable) return ip;
                    if (home && best == null) best = ip;
                }
            }
        } catch (SocketException ignored) { }
        return best;
    }

    private void accept() {
        while (running) {
            try {
                final Socket s = server.accept();
                Thread t = new Thread(new Runnable() {
                    @Override public void run() { handle(s); }
                }, "celular-conexao");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int a = 0, c;
        while ((c = in.read()) >= 0) {
            b.write(c);
            a = (a << 8) | c;
            if (a == 0x0d0a0d0a) break;
            if (b.size() > 8192) throw new IOException("cabeçalho grande demais");
        }
        return new String(b.toByteArray(), UTF8);
    }

    private static String header(String head, String name) {
        for (String line : head.split("\r\n")) {
            int i = line.indexOf(':');
            if (i > 0 && line.substring(0, i).trim().equalsIgnoreCase(name)) return line.substring(i + 1).trim();
        }
        return null;
    }

    private static String query(String path, String name) {
        int q = path.indexOf('?');
        if (q < 0) return null;
        for (String part : path.substring(q + 1).split("&")) {
            int e = part.indexOf('=');
            if (e > 0 && part.substring(0, e).equals(name)) return part.substring(e + 1);
        }
        return null;
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(15000);
            s.setTcpNoDelay(true);
            InputStream in = s.getInputStream();
            OutputStream o = s.getOutputStream();
            String head = readHead(in);
            String[] first = head.split("\r\n", 2)[0].split(" ");
            String path = first.length > 1 ? first[1] : "/";
            String upgrade = header(head, "Upgrade");
            if (upgrade != null && upgrade.equalsIgnoreCase("websocket") && path.startsWith("/ws")) {
                socket(s, in, o, head, path);
                return;
            }
            if (path.equals("/") || path.startsWith("/?")) {
                o.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + page.length
                        + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").getBytes(UTF8));
                o.write(page);
            } else {
                o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(UTF8));
            }
            o.flush();
        } catch (IOException ignored) {
        } finally {
            if (!s.isClosed() && s.isOutputShutdown()) try { s.close(); } catch (IOException ignored) { }
        }
        try { s.close(); } catch (IOException ignored) { }
    }

    private void socket(Socket s, InputStream in, OutputStream o, String head, String path) throws IOException {
        String wsKey = header(head, "Sec-WebSocket-Key");
        String token = query(path, "t");
        if (wsKey == null || !key.equals(query(path, "k")) || token == null || token.length() > 64) {
            o.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(UTF8));
            o.flush();
            s.close();
            return;
        }
        String accept;
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-1");
            accept = base64(sha.digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(UTF8)));
        } catch (Exception e) { throw new IOException(e); }
        o.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                + accept + "\r\n\r\n").getBytes(UTF8));
        o.flush();
        Conn c = new Conn(s, o);
        int i;
        Conn old = null;
        synchronized (live) {
            Integer known = byToken.get(token);
            i = known != null ? known : -1;
            if (i < 0) for (int k = 0; k < COUNT && i < 0; k++) if (live[k] == null && !byToken.containsValue(k)) i = k;
            if (i < 0) for (int k = 0; k < COUNT && i < 0; k++) if (live[k] == null) i = k;
            if (i < 0) { c.text("cheio"); c.close(); return; }
            for (Map.Entry<String, Integer> e : byToken.entrySet()) if (e.getValue() == i && !e.getKey().equals(token)) { byToken.remove(e.getKey()); break; }
            byToken.put(token, i);
            old = live[i];
            live[i] = c;
        }
        if (old != null) { old.replaced = true; old.close(); }
        else out.connected(FIRST + i);
        c.text("ok" + (i + 1));
        try {
            while (running) {
                int b0 = in.read(), b1 = in.read();
                if (b0 < 0 || b1 < 0) break;
                int op = b0 & 0x0f;
                long len = b1 & 0x7f;
                if (len == 126) len = (in.read() << 8) | in.read();
                else if (len == 127) { len = 0; for (int k = 0; k < 8; k++) len = (len << 8) | in.read(); }
                if (len > 4096) break;
                byte[] mask = new byte[4];
                if ((b1 & 0x80) != 0) readFully(in, mask);
                byte[] data = new byte[(int) len];
                readFully(in, data);
                for (int k = 0; k < data.length; k++) data[k] ^= mask[k & 3];
                if (op == 8) break;
                if (op == 9) { c.frame(10, data); continue; }
                if (op != 1) continue;
                String m = new String(data, UTF8);
                if (m.length() > 1 && (m.charAt(0) == 'd' || m.charAt(0) == 'u')) {
                    try { out.button(FIRST + i, Integer.parseInt(m.substring(1)), m.charAt(0) == 'd'); } catch (NumberFormatException ignored) { }
                }
            }
        } catch (IOException ignored) {
        } finally {
            boolean gone;
            synchronized (live) { gone = live[i] == c; if (gone) live[i] = null; }
            c.close();
            if (gone && !c.replaced) out.disconnected(FIRST + i);
        }
    }

    private static void readFully(InputStream in, byte[] b) throws IOException {
        int n = 0;
        while (n < b.length) { int r = in.read(b, n, b.length - n); if (r < 0) throw new IOException("fim"); n += r; }
    }

    private static final char[] B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();

    static String base64(byte[] d) {
        StringBuilder r = new StringBuilder();
        for (int i = 0; i < d.length; i += 3) {
            int n = (d[i] & 255) << 16 | (i + 1 < d.length ? (d[i + 1] & 255) << 8 : 0) | (i + 2 < d.length ? d[i + 2] & 255 : 0);
            r.append(B64[n >> 18 & 63]).append(B64[n >> 12 & 63]);
            r.append(i + 1 < d.length ? B64[n >> 6 & 63] : '=').append(i + 2 < d.length ? B64[n & 63] : '=');
        }
        return r.toString();
    }

    private static final class Conn {
        final Socket s;
        final OutputStream o;
        volatile boolean replaced;
        Conn(Socket s, OutputStream o) { this.s = s; this.o = o; }

        void text(String t) { frame(1, t.getBytes(UTF8)); }

        synchronized void frame(int op, byte[] d) {
            try {
                o.write(0x80 | op);
                if (d.length < 126) o.write(d.length);
                else { o.write(126); o.write(d.length >> 8); o.write(d.length & 255); }
                o.write(d);
                o.flush();
            } catch (IOException e) { close(); }
        }

        void close() { try { s.close(); } catch (IOException ignored) { } }
    }
}
