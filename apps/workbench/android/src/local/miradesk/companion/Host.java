package local.miradesk.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class Host {
    static class Expired extends IOException {}
    final String origin;
    private String cookie;
    Host(String url,String token) throws Exception {
        URI u=new URI(url.trim());
        if(!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getUserInfo()!=null ||
           u.getQuery()!=null || u.getFragment()!=null || !u.getPath().matches("/?|/pair/?"))
            throw new IOException("请填写电脑显示的 HTTPS 配对地址");
        origin=new URI("https",null,u.getHost(),u.getPort(),null,null,null).toASCIIString();cookie=token;
    }
    private HttpsURLConnection connection(String path) throws Exception {
        HttpsURLConnection c=(HttpsURLConnection)new URL(origin+path).openConnection();
        c.setInstanceFollowRedirects(false); c.setUseCaches(false);c.setConnectTimeout(6000);c.setReadTimeout(12000);
        if(cookie!=null)c.setRequestProperty("Cookie",cookie);
        return c;
    }
    private static void body(HttpsURLConnection c,String value,String mime) throws Exception {
        byte[] bytes=value.getBytes(StandardCharsets.UTF_8);c.setRequestMethod("POST");c.setRequestProperty("Content-Type",mime);
        c.setDoOutput(true);c.setFixedLengthStreamingMode(bytes.length);
        try(OutputStream output=c.getOutputStream()){output.write(bytes);}
    }
    void pair(String code) throws Exception {
        HttpsURLConnection c=connection("/pair");
        try{
            body(c,"code="+URLEncoder.encode(code.trim(),"UTF-8"),"application/x-www-form-urlencoded");
            if(c.getResponseCode()!=303)throw new IOException("配对失败，请检查地址和一次性配对码");
            String token=c.getHeaderField("Set-Cookie");
            if(token==null || !token.matches("__Host-miradesk=[0-9a-f]{64};.*"))throw new IOException("宿主未返回有效配对凭证");
            cookie=token.split(";",2)[0];
        }finally{c.disconnect();}
    }
    JSONObject state() throws Exception{return json("/api/state",null);}
    void command(String op,JSONObject p,String requestId) throws Exception {
        json("/api/command",new JSONObject().put("op",op).put("params",p).put("requestId",requestId).toString());
    }
    private JSONObject json(String path,String payload) throws Exception{
        HttpsURLConnection c=connection(path);
        try{
            if(payload!=null)body(c,payload,"application/json");
            int status=c.getResponseCode();
            if(status==401)throw new Expired();
            InputStream stream=status<300?c.getInputStream():c.getErrorStream();
            if(stream==null)throw new IOException("宿主返回 "+status);
            StringBuilder text=new StringBuilder();
            try(Reader reader=new InputStreamReader(stream,StandardCharsets.UTF_8)){
                char[] buf=new char[8192];int n;
                while((n=reader.read(buf))!=-1){text.append(buf,0,n);if(text.length()>32_000_000)throw new IOException("空间数据超过手机可读取范围");}
            }
            if(status<200||status>=300){
                String error="宿主返回 "+status;
                try{error=new JSONObject(text.toString()).optString("error",error);}catch(JSONException ignored){}
                if(status==403 && path.equals("/api/state"))throw new Expired();
                throw new IOException(error);
            }
            return new JSONObject(text.toString());
        }finally{c.disconnect();}
    }
    private static final String ALIAS="miradesk.pair.v1";
    private static SharedPreferences prefs(Context app){return app.getSharedPreferences("host",Context.MODE_PRIVATE);}
    private static SecretKey key() throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    void save(Context app) throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
        c.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
        prefs(app).edit().putString("origin",origin).putString("iv",Base64.encodeToString(c.getIV(),Base64.NO_WRAP))
            .putString("token",Base64.encodeToString(c.doFinal(cookie.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP)).apply();
    }
    static Host load(Context app) {
        SharedPreferences p=prefs(app);String origin=p.getString("origin",null);
        if(origin==null)return null;
        try{
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),
                new GCMParameterSpec(128,Base64.decode(p.getString("iv",""),Base64.NO_WRAP)));
            c.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
            return new Host(origin,new String(c.doFinal(Base64.decode(p.getString("token",""),Base64.NO_WRAP)),StandardCharsets.UTF_8));
        }catch(Exception ignored){forget(app);return null;}
    }
    static void forget(Context app){prefs(app).edit().clear().apply();}
}
