// Microsoft Graph Copilot Chat (preview). A public client, with delegated user permissions.
// Access tokens, device codes and refresh tokens never enter the UI, settings, or stage files.
import { setTimeout as wait } from "node:timers/promises";

export { isM365Name as isM365 } from "./model-name.js";
const permissions = ["Sites.Read.All","Mail.Read","People.Read.All","OnlineMeetingTranscript.Read.All","Chat.Read","ChannelMessage.Read.All","ExternalItem.Read.All"];
const scope = permissions.map(p => "https://graph.microsoft.com/" + p).join(" ") + " offline_access";
const guid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export function validateRegistration({m365Client,m365Tenant}) {
  if (!guid.test(m365Client) || !guid.test(m365Tenant))
    throw Error("Microsoft 365 のクライアント ID とテナント ID を設定してください。");
}

export function createM365({request=globalThis.fetch, sleep=wait}={}) {
  let session;
  async function ask(config, prompt, signal, notify) {
    validateRegistration(config);
    const {m365Client:client_id,m365Tenant:tenant}=config;
    const key=tenant+"/"+client_id;
    if(session?.key!==key)session=null;
    const auth=async (path, params)=>{
      const r=await request("https://login.microsoftonline.com/"+tenant+"/oauth2/v2.0/"+path,{
        method:"POST",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),
        body:new URLSearchParams({client_id,...params})
      });
      const data=await r.json();
      if(!r.ok&&!data.error)throw Error("Microsoft Entra HTTP "+r.status);
      return data;
    };
    const remember=(data,refresh)=>{
      signal.throwIfAborted();
      if(!data.access_token)throw Error("Microsoft Entra の認証に失敗しました。"+String(data.error||"").slice(0,80));
      session={key,access:data.access_token,refresh:data.refresh_token||refresh,until:Date.now()+Number(data.expires_in)*1000};
    };
    if(session && session.until<Date.now()+60000){
      const refresh=session.refresh;
      session=null;
      if(refresh){
        const data=await auth("token",{grant_type:"refresh_token",refresh_token:refresh});
        if(data.access_token)remember(data,refresh);
      }
    }
    if(!session){
      const d=await auth("devicecode",{scope});
      if(!d.user_code||!d.device_code)throw Error("Entra の登録とパブリック クライアント設定を確認してください。"+(d.error||""));
      notify({code:d.user_code});
      const end=Date.now()+d.expires_in*1000;
      let delay=Math.max(1,Number(d.interval)||5);
      while(Date.now()<end){
        await sleep(delay*1000,undefined,{signal});
        const data=await auth("token",{grant_type:"urn:ietf:params:oauth:grant-type:device_code",device_code:d.device_code});
        if(data.error==="authorization_pending")continue;
        if(data.error==="slow_down"){delay+=5;continue}
        remember(data);
        break;
      }
      if(!session)throw Error("サインインの有効時間が切れました。");
    }
    signal.throwIfAborted();
    notify({sending:true});
    const post=async (path, body)=>{
      const r=await request("https://graph.microsoft.com/beta/copilot/conversations"+path,{
        method:"POST",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),
        headers:{Authorization:"Bearer "+session.access,"Content-Type":"application/json"},body:JSON.stringify(body)
      });
      if(!r.ok){
        if(r.status===401)session=null;
        const reason={401:"再度サインインしてください。",403:"組織の権限とライセンスを確認してください。",429:"利用上限です。時間を置いてください。"};
        throw Error("Microsoft Graph HTTP "+r.status+" "+(reason[r.status]||"依頼を完了できませんでした。"));
      }
      return r.json();
    };
    // Isolate turns. Only the explicit current stage and request are needed for an edit.
    const {id}=await post("",{});
    if(!id||typeof id!=="string")throw Error("Copilot の会話を開始できませんでした。");
    const result=await post("/"+encodeURIComponent(id)+"/chat",{
      message:{text:prompt},locationHint:{timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"},
      contextualResources:{webContext:{isWebEnabled:false}}
    });
    const answer=result.messages?.at(-1)?.text;
    if(!answer||answer===prompt)throw Error("Copilot の回答がありません。");
    return answer;
  }
  return {ask,forget(){session=null}};
}
