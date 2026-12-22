const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
function safeEndpoint(raw){
 let u;try{u=new URL(raw)}catch{return null}
 if(u.protocol!=="https:"||u.username||u.password)return null;
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h==="127.0.0.1"||h==="0.0.0.0"||h==="::1"||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))return null;
 return u;
}
async function readProviderResponse(res){
 const data=await res.json().catch(()=>({}));
 if(!res.ok){const message=data?.error?.message||data?.message||("Provider returned HTTP "+res.status);throw new Error(String(message).slice(0,400))}
 return data;
}
exports.handler=async(event)=>{
 if(event.httpMethod==="OPTIONS")return json(204,{});
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  if((event.body||"").length>180000)return json(413,{error:"Request too large"});
  const input=JSON.parse(event.body||"{}");
  const provider=String(input.provider||"OpenAI"),key=String(input.key||""),model=String(input.model||"");
  const system=String(input.system||"").slice(0,50000);
  const messages=Array.isArray(input.messages)?input.messages.slice(-24).map(m=>({role:m.role==="assistant"?"assistant":"user",content:String(m.content||"").slice(0,8000)})):[];
  if(!key||!model||!messages.length)return json(400,{error:"请检查 API Key、模型名称和聊天内容"});
  if(provider==="Claude"){
   const base=safeEndpoint(input.url||"https://api.anthropic.com/v1");if(!base)return json(400,{error:"Claude 接口地址必须是有效的 HTTPS 地址"});
   const endpoint=base.pathname.endsWith("/messages")?base:new URL(base.toString().replace(/\/$/,"")+"/messages");
   const data=await readProviderResponse(await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json","x-api-key":key,"anthropic-version":"2023-06-01"},body:JSON.stringify({model,max_tokens:1400,system,messages})}));
   return json(200,{reply:(data.content||[]).filter(x=>x.type==="text").map(x=>x.text).join("\n")});
  }
  if(provider==="Gemini"){
   const base=safeEndpoint(input.url||"https://generativelanguage.googleapis.com/v1beta");if(!base)return json(400,{error:"Gemini 接口地址必须是有效的 HTTPS 地址"});
   const root=base.toString().replace(/\/$/,"");
   const endpoint=root+"/models/"+encodeURIComponent(model)+":generateContent?key="+encodeURIComponent(key);
   const contents=messages.map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]}));
   const data=await readProviderResponse(await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents,generationConfig:{maxOutputTokens:1400,temperature:.9}})}));
   return json(200,{reply:(data.candidates?.[0]?.content?.parts||[]).map(x=>x.text||"").join("\n")});
  }
  const base=safeEndpoint(input.url);if(!base)return json(400,{error:"API 站点必须使用有效的 HTTPS Base URL"});
  let endpoint=base.toString().replace(/\/$/,"");
  if(!endpoint.endsWith("/chat/completions"))endpoint+="/chat/completions";
  const data=await readProviderResponse(await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+key},body:JSON.stringify({model,messages:[{role:"system",content:system},...messages],temperature:.9,max_tokens:1400})}));
  return json(200,{reply:data.choices?.[0]?.message?.content||""});
 }catch(error){return json(502,{error:String(error?.message||"模型请求失败").slice(0,400)})}
};