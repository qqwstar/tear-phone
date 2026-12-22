const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
function safeEndpoint(raw,fallback){let u;try{u=new URL(raw||fallback)}catch{return null}if(u.protocol!=="https:"||u.username||u.password)return null;const h=u.hostname.toLowerCase();if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h==="127.0.0.1"||h==="0.0.0.0"||h==="::1"||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))return null;return u}
async function readResponse(res){const d=await res.json().catch(()=>({}));if(!res.ok)throw new Error(String(d?.error?.message||d?.message||("服务商返回 HTTP "+res.status)).slice(0,400));return d}
exports.handler=async event=>{
 if(event.httpMethod==="OPTIONS")return json(204,{});
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  if((event.body||"").length>5700000)return json(413,{error:"音频请求过大，请将文件压缩到 4MB 以内"});
  const x=JSON.parse(event.body||"{}"),provider=String(x.provider||""),key=String(x.key||""),model=String(x.model||""),audio=String(x.audio||""),mime=String(x.mimeType||"audio/mpeg");
  if(!key||!model||!audio)return json(400,{error:"缺少 API Key、模型或音频文件"});
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(audio)||audio.length>5500000)return json(400,{error:"音频数据格式无效或文件过大"});
  const prompt="请真正分析随请求附带的音乐音频，而不是只根据歌名猜测。角色人设："+String(x.persona||"").slice(0,6000)+"。\n歌曲信息："+String(x.title||"").slice(0,120)+" / "+String(x.artist||"").slice(0,120)+"。\n用户补充："+String(x.note||"").slice(0,500)+"。\n近期对话：\n"+String(x.history||"").slice(0,3000)+"。\n请以这个角色自己的口吻回应：说说你实际听到的声音、节奏、乐器或人声特点，以及它带给你的感受；如果听不清歌词或无法确认某个细节，就坦白说明，不要编造歌词、曲名背景或假装听清。自然聊天，不要写分析报告，不要复述任务。";
  if(provider==="Gemini"){
   const base=safeEndpoint(x.url,"https://generativelanguage.googleapis.com/v1beta");if(!base)return json(400,{error:"Gemini 地址必须是有效 HTTPS 地址"});
   const endpoint=base.toString().replace(/\/$/,"")+"/models/"+encodeURIComponent(model)+":generateContent?key="+encodeURIComponent(key);
   const d=await readResponse(await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:"你是一个有独立性格与真实反应的聊天角色。你只能根据本次实际收到的音频和上下文回应。"}]},contents:[{role:"user",parts:[{text:prompt},{inlineData:{mimeType:mime,data:audio}}]}],generationConfig:{maxOutputTokens:1200,temperature:.85}})}));
   return json(200,{reply:(d.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("\n"),provider:"Gemini"});
  }
  if(provider==="OpenAI"||provider==="OpenAI Compatible"){
   const format=mime==="audio/wav"||mime==="audio/x-wav"?"wav":mime==="audio/mpeg"||mime==="audio/mp3"?"mp3":null;
   if(!format)return json(400,{error:"GPT 音频输入目前仅接受 MP3 或 WAV 文件"});
   const base=safeEndpoint(x.url,"https://api.openai.com/v1");if(!base)return json(400,{error:"GPT 接口地址必须是有效 HTTPS 地址"});
   let endpoint=base.toString().replace(/\/$/,"");if(!endpoint.endsWith("/chat/completions"))endpoint+="/chat/completions";
   const d=await readResponse(await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+key},body:JSON.stringify({model,messages:[{role:"system",content:"你是一个有独立性格与真实反应的聊天角色。只根据实际收到的音频回应，不确定就坦白。"},{"role":"user","content":[{type:"text",text:prompt},{type:"input_audio",input_audio:{data:audio,format}}]}],temperature:.85,max_tokens:1200})}));
   const content=d.choices?.[0]?.message?.content,reply=Array.isArray(content)?content.map(p=>p.text||"").join("\n"):String(content||"");
   return json(200,{reply,provider:"OpenAI"});
  }
  return json(400,{error:"该服务商暂不支持音频聆听。请切换 Gemini 或支持音频输入的 GPT 模型。"});
 }catch(e){return json(502,{error:String(e?.message||"音频聆听失败").slice(0,400)})}
};
