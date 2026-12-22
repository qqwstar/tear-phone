const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
function safeEndpoint(raw){
 let u;try{u=new URL(raw)}catch{return null}
 if(u.protocol!=="https:"||u.username||u.password)return null;
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h==="127.0.0.1"||h==="0.0.0.0"||h==="::1"||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))return null;
 return u;
}
function endpointFor(base,path){
 const u=new URL(base.toString());
 u.pathname=u.pathname.replace(/\/$/,"");
 if(!u.pathname.endsWith(path))u.pathname+="/"+path;
 return u;
}
function decodeImage(value){
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(value||""));
 if(!match)return null;
 const bytes=Buffer.from(match[2],"base64");
 if(!bytes.length||bytes.length>3*1024*1024)return null;
 return {mime:match[1],bytes};
}
exports.handler=async(event)=>{
 if(event.httpMethod==="OPTIONS")return json(204,{});
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  if((event.body||"").length>5200000)return json(413,{error:"请求过大，请使用较小的参考照片"});
  const input=JSON.parse(event.body||"{}");
  const base=safeEndpoint(input.url||"");
  const key=String(input.key||""),model=String(input.model||""),prompt=String(input.prompt||"").trim();
  if(!base)return json(400,{error:"生图站点必须是有效的 HTTPS Base URL"});
  if(!key||!model||!prompt)return json(400,{error:"请检查生图 API Key、模型名称和画面提示词"});
  const refs=Array.isArray(input.references)?input.references.slice(0,2):[];
  const decoded=[];
  for(const ref of refs){
   const img=decodeImage(ref.data);
   if(!img)return json(400,{error:"参考照片格式不支持或文件过大，请重新上传 JPG、PNG 或 WebP 图片"});
   decoded.push({...img,kind:ref.kind==="user"?"user":"char"});
  }
  let response;
  if(decoded.length){
   const form=new FormData();
   form.append("model",model);
   form.append("prompt",prompt.slice(0,12000));
   form.append("size",["1024x1024","1536x1024","1024x1536"].includes(input.size)?input.size:"1024x1024");
   form.append("n","1");
   decoded.forEach((img,index)=>{
    const ext=img.mime==="image/jpeg"?"jpg":img.mime.split("/")[1];
    form.append("image[]",new Blob([img.bytes],{type:img.mime}),"reference-"+img.kind+"-"+index+"."+ext);
   });
   response=await fetch(endpointFor(base,"images/edits"),{method:"POST",headers:{"authorization":"Bearer "+key},body:form});
  }else{
   response=await fetch(endpointFor(base,"images/generations"),{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+key},body:JSON.stringify({model,prompt:prompt.slice(0,12000),size:["1024x1024","1536x1024","1024x1536"].includes(input.size)?input.size:"1024x1024",n:1})});
  }
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   const message=data?.error?.message||data?.message||("生图服务返回 HTTP "+response.status);
   return json(response.status>=400&&response.status<500?400:502,{error:String(message).slice(0,450),referenceMode:decoded.length>0});
  }
  const first=data?.data?.[0]||data?.images?.[0]||{};
  const imageUrl=typeof first.url==="string"?first.url:"";
  const imageBase64=typeof first.b64_json==="string"?first.b64_json:(typeof first.base64==="string"?first.base64:"");
  if(!imageUrl&&!imageBase64)return json(502,{error:"服务已响应，但没有返回可识别的图片 URL 或 b64_json。请确认站点兼容 OpenAI Images API。"});
  return json(200,{image:imageUrl||("data:image/png;base64,"+imageBase64),revisedPrompt:String(first.revised_prompt||"").slice(0,1000),referenceMode:decoded.length>0,usedReferences:decoded.map(x=>x.kind)});
 }catch(error){return json(502,{error:String(error?.message||"生图请求失败").slice(0,450)})}
};
