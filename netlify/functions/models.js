const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
function safeEndpoint(raw){let u;try{u=new URL(raw)}catch{return null}if(u.protocol!=="https:"||u.username||u.password)return null;const h=u.hostname.toLowerCase();if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h==="127.0.0.1"||h==="0.0.0.0"||h==="::1"||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))return null;return u}
exports.handler=async(event)=>{
 if(event.httpMethod==="OPTIONS")return json(204,{});
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  if((event.body||"").length>12000)return json(413,{error:"Request too large"});
  const input=JSON.parse(event.body||"{}"),provider=String(input.provider||"OpenAI"),key=String(input.key||"");
  if(!key)return json(400,{error:"请填写 API Key"});
  const base=safeEndpoint(input.url||(provider==="Gemini"?"https://generativelanguage.googleapis.com/v1beta":provider==="Claude"?"https://api.anthropic.com/v1":""));
  if(!base)return json(400,{error:"请填写有效的 HTTPS Base URL"});
  const root=base.toString().replace(/\/$/,"");
  let endpoint=root+"/models",headers={};
  if(provider==="Claude"){headers={"x-api-key":key,"anthropic-version":"2023-06-01"}}
  else if(provider==="Gemini"){endpoint=root+"/models?key="+encodeURIComponent(key)}
  else{headers={authorization:"Bearer "+key}}
  const response=await fetch(endpoint,{headers});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)return json(response.status,{error:String(data?.error?.message||data?.message||("模型列表请求失败（HTTP "+response.status+"）")).slice(0,300)});
  let models=[];
  if(provider==="Gemini")models=(data.models||[]).filter(x=>!x.supportedGenerationMethods||x.supportedGenerationMethods.includes("generateContent")).map(x=>({id:String(x.name||"").replace(/^models\//,""),name:x.displayName||x.name}));
  else models=(data.data||data.models||[]).map(x=>({id:String(x.id||x.name||x),name:String(x.display_name||x.displayName||x.id||x.name||x)}));
  return json(200,{models:models.filter(x=>x.id)});
 }catch(error){return json(502,{error:String(error?.message||"获取模型列表失败").slice(0,300)})}
};