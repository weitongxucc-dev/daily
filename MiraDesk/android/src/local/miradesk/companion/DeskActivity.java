package local.miradesk.companion;

import android.app.*;
import android.os.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.content.res.ColorStateList;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.util.UUID;
import java.util.concurrent.*;
import javax.net.ssl.SSLException;
import org.json.*;

public final class DeskActivity extends Activity {
    private static final int INK=0xff203429,ACCENT=0xff286444,SECONDARY=0xff58695c,PAPER=0xfffafaf5;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private final Handler main=new Handler(Looper.getMainLooper());
    private Host host;
    private JSONObject state,space;
    private String page="tasks",selection="",status="";
    private LinearLayout shell,content;private TextView notice;private ScrollView scroller;
    private boolean resumed,busy;private int generation;
    private final Runnable poll=()->refresh(false);
    private AlertDialog editor;

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);host=Host.load(this);
        if(saved!=null){page=saved.getString("page","tasks");selection=saved.getString("selected","");}
        if(host==null)pairView();else workspace(false);
    }
    @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);out.putString("page",page);out.putString("selected",selection);}
    @Override protected void onResume(){super.onResume();resumed=true;refresh(false);}
    @Override protected void onPause(){super.onPause();resumed=false;main.removeCallbacks(poll);}
    @Override protected void onDestroy(){super.onDestroy();generation++;io.shutdownNow();main.removeCallbacks(poll);}
    @Override public void onBackPressed(){if(host!=null&&!selection.isEmpty()){selection="";workspace(false);}else super.onBackPressed();}
    private int dp(int n){return (int)(getResources().getDisplayMetrics().density*n+0.5f);}
    private LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    private void root(){
        shell=column();shell.setBackgroundColor(PAPER);shell.setPadding(dp(18),dp(10),dp(18),dp(8));
        setContentView(shell);
        shell.setOnApplyWindowInsetsListener((v,in)->{shell.setPadding(dp(18)+in.getSystemWindowInsetLeft(),dp(10)+in.getSystemWindowInsetTop(),dp(18)+in.getSystemWindowInsetRight(),dp(8)+in.getSystemWindowInsetBottom());return in;});
        shell.requestApplyInsets();
    }
    private TextView text(LinearLayout target,String s,int size,int color){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);
        t.setPadding(0,dp(4),0,dp(4));target.addView(t);return t;
    }
    private void title(LinearLayout target,String s){TextView t=text(target,s,25,INK);t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);}
    private Button button(LinearLayout target,String label,Runnable run){
        Button b=new Button(this);b.setText(label);b.setTextColor(ACCENT);b.setAllCaps(false);
        b.setBackgroundTintList(ColorStateList.valueOf(0xffe5efe4));b.setOnClickListener(v->run.run());
        if(target.getOrientation()==LinearLayout.HORIZONTAL)target.addView(b,new LinearLayout.LayoutParams(0,-2,1));else target.addView(b);return b;
    }
    private void row(LinearLayout target,String top,String sub,Runnable run){
        LinearLayout line=column();line.setPadding(dp(10),dp(7),dp(10),dp(7));line.setMinimumHeight(dp(52));
        text(line,top,17,INK).setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        if(!sub.isEmpty())text(line,sub,14,SECONDARY);
        if(run!=null){line.setFocusable(true);line.setOnClickListener(v->run.run());line.setContentDescription(top+"，"+sub);}
        target.addView(line);View border=new View(this);border.setBackgroundColor(0xffdfe5db);target.addView(border,-1,dp(1));
    }
    private void scroll(){scroller=new ScrollView(this);content=column();scroller.addView(content);shell.addView(scroller,new LinearLayout.LayoutParams(-1,0,1));}
    private void setStatus(String value){status=value;if(notice!=null)notice.setText(value);}
    private void pairView(){
        root();scroll();title(content,"连接 MiraDesk");text(content,"在电脑的设备配对页面生成地址和一次性配对码。",15,SECONDARY);
        EditText address=field(content,"HTTPS 配对地址");address.setSingleLine();address.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        EditText code=field(content,"一次性配对码");code.setSingleLine();code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        notice=text(content,status,14,SECONDARY);notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        Button connect=button(content,"连接工作空间",()->{
            if(busy)return;String url=address.getText().toString(),pin=code.getText().toString();
            if(pin.trim().isEmpty()){code.setError("请输入配对码");return;}
            busy=true;int ticket=generation;setStatus("正在连接…");
            io.execute(()->{try{
                Host target=new Host(url,null);target.pair(pin);JSONObject result=target.state();
                if(result.optJSONArray("spaces")==null||result.getJSONArray("spaces").length()!=1)throw new Exception("设备未关联单一空间");
                main.post(()->{if(ticket!=generation)return;busy=false;try{target.save(this);host=target;status="";apply(result,true);schedule();}
                  catch(Exception e){setStatus("无法安全保存设备凭证，请重新配对");}});
            }catch(Exception e){main.post(()->{if(ticket==generation){busy=false;setStatus(error(e));}});}});
        });
        text(content,"使用自签发的内网证书时，请先在 Android 系统中安装宿主的 CA 证书。",13,SECONDARY);
    }
    private EditText field(LinearLayout target,String name){
        TextView label=text(target,name,14,SECONDARY);EditText input=new EditText(this);input.setId(View.generateViewId());
        label.setLabelFor(input.getId());input.setContentDescription(name);target.addView(input);return input;
    }
    private String error(Exception e){return e instanceof SSLException?"证书验证失败，请核对地址、证书名称与系统信任的 CA。":e.getLocalizedMessage()==null?"连接失败，请检查宿主和网络。":e.getLocalizedMessage();}
    private void forget(String reason){
        generation++;busy=false;submitting=false;main.removeCallbacks(poll);Host.forget(this);host=null;space=null;state=null;selection="";page="tasks";status=reason;
        if(editor!=null)editor.dismiss();pairView();
    }
    private void schedule(){main.removeCallbacks(poll);if(resumed && host!=null)main.postDelayed(poll,4000);}
    private void refresh(boolean force){
        if(host==null||!resumed)return;
        if(busy){schedule();return;}busy=true;
        Host target=host;int ticket=generation;
        io.execute(()->{try{JSONObject next=target.state();main.post(()->{if(ticket!=generation)return;busy=false;apply(next,force);schedule();});}
            catch(Exception e){main.post(()->{if(ticket!=generation)return;busy=false;if(e instanceof Host.Expired)forget("设备配对已失效，请重新连接。");else{setStatus(error(e));schedule();}});}});
    }
    private void apply(JSONObject next,boolean force){
        JSONArray rows=next.optJSONArray("spaces");
        if(rows==null||rows.length()!=1){forget("无法访问已配对空间");return;}
        boolean changed=state==null||next.optLong("revision")!=state.optLong("revision");
        state=next;space=rows.optJSONObject(0);setStatus("");
        if(force||changed)workspace(true);
    }
    private void workspace(boolean keepScroll){
        int y=keepScroll&&scroller!=null?scroller.getScrollY():0;
        root();title(shell,space==null?"MiraDesk":space.optString("name","MiraDesk"));
        if(state!=null)text(shell,state.optString("actorName")+" · "+role(state.optString("actorRole")),13,SECONDARY);
        LinearLayout tabs=new LinearLayout(this);shell.addView(tabs);
        button(tabs,"任务",()->go("tasks",""));button(tabs,"频道",()->go("rooms",""));button(tabs,"设备",()->go("device",""));
        notice=text(shell,status,13,SECONDARY);notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        scroll();
        if(space==null){text(content,"正在读取空间…",16,SECONDARY);return;}
        if(page.equals("device")){
            text(content,host.origin,18,INK);button(content,"立即刷新",()->refresh(true));
            button(content,"断开此设备",()->confirm("断开此设备","下次连接需要新的配对码。",()->forget("已断开连接。")));return;
        }
        if(!selection.isEmpty())button(content,"返回列表",()->go(page,""));
        if(page.equals("rooms"))rooms();else tasks();
        ScrollView view=scroller;if(y>0)view.post(()->view.scrollTo(0,y));
    }
    private void go(String screen,String selected){page=screen;selection=selected;workspace(false);}
    private static String role(String key){switch(key){case "viewer":return "只读成员";case "member":return "成员";case "admin":return "管理员";default:return "空间所有者";}}
    private boolean editable(){return !"viewer".equals(state.optString("actorRole"));}
    private static JSONArray rows(JSONObject o,String key){JSONArray v=o.optJSONArray(key);return v==null?new JSONArray():v;}
    private static JSONObject find(JSONArray rows,String id){for(int i=0;i<rows.length();i++){JSONObject v=rows.optJSONObject(i);if(v!=null&&id.equals(v.optString("id")))return v;}return null;}
    private static String statusName(String s){switch(s){case "review":return "待验收";case "waiting":return "等待答复";case "running":return "执行中";case "queued":return "排队中";case "paused":return "已暂停";case "failed":return "执行失败";case "accepted":return "已验收";case "archived":return "已归档";default:return s;}}
    private void rooms(){
        JSONArray list=rows(space,"channels");
        if(selection.isEmpty()){
            for(int i=0;i<list.length();i++){JSONObject c=list.optJSONObject(i);if(c!=null)row(content,c.optString("name"),rows(c,"messages").length()+" 条消息",()->go("rooms",c.optString("id")));}return;
        }
        JSONObject c=find(list,selection);if(c==null){text(content,"频道已移除",16,SECONDARY);return;}
        title(content,c.optString("name"));
        if(editable())button(content,"发消息",()->input("发消息","消息正文",s->command("message.send",params("channel",selection,"text",s))));
        JSONArray messages=rows(c,"messages");
        for(int i=messages.length()-1;i>=Math.max(0,messages.length()-100);i--){JSONObject m=messages.optJSONObject(i);if(m!=null)row(content,m.optString("author"),m.optString("body"),null);}
        if(messages.length()>100)text(content,"显示最近 100 条消息",13,SECONDARY);
    }
    private void tasks(){
        JSONArray list=rows(space,"tasks");
        if(selection.isEmpty()){
            if(list.length()==0)text(content,"空间中暂无任务",16,SECONDARY);
            for(int i=0;i<list.length();i++){JSONObject t=list.optJSONObject(i);if(t!=null)row(content,t.optString("title"),statusName(t.optString("status")),()->go("tasks",t.optString("id")));}return;
        }
        JSONObject t=find(list,selection);if(t==null){text(content,"任务已移除",16,SECONDARY);return;}
        title(content,t.optString("title"));text(content,statusName(t.optString("status")),14,ACCENT);text(content,t.optString("prompt"),16,INK);
        JSONArray versions=rows(t,"versions");String version=versions.optString(versions.length()-1,"");
        JSONObject doc=find(rows(space,"docs"),version);
        if(doc!=null){row(content,"交付物 · v"+doc.optInt("version"),doc.optString("body"),null);
            JSONArray files=rows(doc,"files");for(int i=0;i<files.length();i++){JSONObject f=files.optJSONObject(i);if(f!=null)row(content,f.optString("path"),"查看文件",()->new AlertDialog.Builder(this).setTitle(f.optString("path")).setMessage(f.optString("text")).setPositiveButton("关闭",null).show());}}
        if("review".equals(t.optString("status"))&&editable()){
            button(content,"通过验收",()->confirm("通过验收","确认验收当前版本？",()->command("task.accept",params("id",selection,"expectedVersion",version))));
            button(content,"退回修改",()->input("退回修改","修改意见",s->command("task.revise",params("id",selection,"expectedVersion",version,"text",s))));
        }
        JSONObject q=t.optJSONObject("question");
        if(q!=null && "waiting".equals(t.optString("status"))){
            text(content,q.optString("text"),18,INK);
            if(editable()&&"handoff".equals(q.optString("kind"))){
                String who=state.optString("actorId");
                if(who.equals(q.optString("assignee"))||who.equals("owner"))for(String action:new String[]{"done","pause"}){
                    String label=action.equals("done")?"已完成本人操作":"暂缓操作";
                    button(content,label,()->confirm(label,q.optString("text"),()->command("task.handback",params("id",selection,"question",q.optString("id"),"outcome",action))));}
            }else if(editable()){
                JSONArray options=rows(q,"options");Send answer=s->command("task.answer",params("id",selection,"question",q.optString("id"),"text",s));
                for(int i=0;i<options.length();i++){String value=options.optString(i);button(content,value,()->confirm("提交答复",value,()->answer.send(value)));}
                if(options.length()==0)button(content,"答复问题",()->input("答复问题",q.optString("text"),answer));
            }
        }
        JSONArray events=rows(t,"events");if(events.length()>0)text(content,"任务进度",18,INK);
        for(int i=events.length()-1;i>=Math.max(0,events.length()-50);i--){JSONObject e=events.optJSONObject(i);if(e!=null)row(content,e.optString("body"),e.optString("at"),null);}
    }
    private interface Send {void send(String value);}
    private void confirm(String title,String message,Runnable action){editor=new AlertDialog.Builder(this).setTitle(title).setMessage(message).setNegativeButton("取消",null).setPositiveButton("确定",(d,w)->action.run()).show();}
    private void input(String title,String label,Send action){
        LinearLayout wrap=column();wrap.setPadding(dp(18),0,dp(18),0);EditText text=field(wrap,label);text.setMinLines(2);
        editor=new AlertDialog.Builder(this).setTitle(title).setView(wrap).setNegativeButton("取消",null).setPositiveButton("发送",null).show();
        editor.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{String value=text.getText().toString().trim();if(value.isEmpty()){text.setError("请输入内容");return;}editor.dismiss();action.send(value);});
    }
    private JSONObject params(String... keys){
        JSONObject p=new JSONObject();
        try{p.put("space",space.optString("id"));for(int i=0;i<keys.length;i+=2)p.put(keys[i],keys[i+1]);}
        catch(JSONException impossible){throw new IllegalStateException(impossible);}return p;
    }
    private boolean submitting;
    private void command(String op,JSONObject params){
        if(submitting||host==null)return;
        submitting=true;Host target=host;int ticket=generation;String id=UUID.randomUUID().toString();
        io.execute(()->{try{try{target.command(op,params,id);}catch(java.net.SocketTimeoutException timeout){target.command(op,params,id);}
            main.post(()->{if(ticket==generation){submitting=false;refresh(true);}});
        }catch(Exception e){main.post(()->{if(ticket!=generation)return;submitting=false;if(e instanceof Host.Expired)forget("设备配对已失效，请重新连接。");
            else{Toast.makeText(this,error(e),Toast.LENGTH_LONG).show();refresh(true);}});}});
    }
}
