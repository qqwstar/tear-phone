const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"},body:JSON.stringify(body)});
function safeEndpoint(raw){
 let u;try{u=new URL(raw)}catch{return null}
 if(u.protocol!=="https:"||u.username||u.password)return null;
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h==="127.0.0.1"||h==="0.0.0.0"||h==="::1"||/^10\./.test(h)||/^192\.168\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))return null;
 return u;
}
function endpointFor(base,path){
 const u=new URL(base.toString());u.pathname=u.pathname.replace(/\/$/,"");
 if(!u.pathname.endsWith(path))u.pathname+="/"+path;
 return u;
}
function decodeImage(value){
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(value||""));
 if(!match)return null;const bytes=Buffer.from(match[2],"base64");
 if(!bytes.length||bytes.length>3*1024*1024)return null;
 return {mime:match[1],bytes,b64:bytes.toString("base64")};
}
function aspect(size){return size==="1536x1024"?"3:2":size==="1024x1536"?"2:3":"1:1"}
function dimensions(size){return size==="1536x1024"?{width:1216,height:832}:size==="1024x1536"?{width:832,height:1216}:{width:1024,height:1024}}
function resultImage(image,mime="image/png",extra={}){return json(200,{image:image.startsWith("data:")?image:"data:"+mime+";base64,"+image,...extra})}
exports.handler=async(event)=>{
 if(event.httpMethod==="OPTIONS")return json(204,{});
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  if((event.body||"").length>5200000)return json(413,{error:"请求过大，请使用较小的参考照片"});
  const input=JSON.parse(event.body||"{}"),provider=String(input.provider||"openai").toLowerCase();
  const defaults={openai:"https://api.openai.com/v1",gpt:"https://api.openai.com/v1",gemini:"https://generativelanguage.googleapis.com/v1beta",novelai:"https://image.novelai.net",compatible:""};
  const rawBase=String(input.url||defaults[provider]||"");
  const base=safeEndpoint(rawBase),key=String(input.key||""),model=String(input.model||""),prompt=String(input.prompt||"").trim();
  if(!["openai","gpt","gemini","novelai","compatible"].includes(provider))return json(400,{error:"不支持的生图服务商"});
  if(!base)return json(400,{error:"请填写有效的 HTTPS API Base URL"});
  if(!key||!model||!prompt)return json(400,{error:"请检查 API Key、模型名称和画面提示词"});
  const refs=Array.isArray(input.references)?input.references.slice(0,2):[],decoded=[];
  for(const ref of refs){const img=decodeImage(ref.data);if(!img)return json(400,{error:"参考照片格式不支持或文件过大，请重新上传 JPG、PNG 或 WebP 图片"});decoded.push({...img,kind:ref.kind==="user"?"user":"char"})}
  const size=["1024x1024","1536x1024","1024x1536"].includes(input.size)?input.size:"1024x1024";
  const referenceGuide=decoded.length?"参考图身份顺序必须严格对应： "+decoded.map((img,index)=>"第 "+(index+1)+" 张参考图是 "+(img.kind==="char"?"Char（角色本人）":"User（用户本人）")+", 只用于对应人物身份，不要交换两个人的脸部特征。").join(" ") : "";
  const guidedPrompt=[prompt,referenceGuide].filter(Boolean).join("\n");
  let response,data;
  if(provider==="gemini"){
   const url=endpointFor(base,"models/"+encodeURIComponent(model)+":generateContent");url.searchParams.set("key",key);
   const parts=[{text:guidedPrompt.slice(0,14000)},...decoded.flatMap((img,index)=>[{text:"接下来这张参考照片是 "+(img.kind==="char"?"Char（角色本人）":"User（用户本人）")+" 的身份参考，请勿与另一人物混淆。"}, {inlineData:{mimeType:img.mime,data:img.b64}}])];
   response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts}],generationConfig:{responseModalities:["TEXT","IMAGE"],imageConfig:{aspectRatio:aspect(size)}}})});
   data=await response.json().catch(()=>({}));
   if(!response.ok){const msg=data?.error?.message||("Gemini 返回 HTTP "+response.status);return json(400,{error:String(msg).slice(0,450),provider,referenceMode:decoded.length>0})}
   const partsOut=data?.candidates?.[0]?.content?.parts||[],imagePart=partsOut.find(p=>p.inlineData?.data);
   if(!imagePart)return json(502,{error:"Gemini 已响应，但没有返回图片。请确认所选模型支持图片生成，并允许 TEXT + IMAGE 输出。",provider});
   return resultImage(imagePart.inlineData.data,imagePart.inlineData.mimeType||"image/png",{provider,referenceMode:decoded.length>0,usedReferences:decoded.map(x=>x.kind)});
  }
  if(provider==="novelai"){
   const dims=dimensions(size),parameters={width:dims.width,height:dims.height,n_samples:1,steps:28,scale:5,sampler:"k_euler_ancestral",noise_schedule:"karras",qualityToggle:true,sm:true,sm_dyn:true,negative_prompt:String(input.negativePrompt||"").slice(0,4000),prompt:guidedPrompt.slice(0,14000)};
   if(decoded.length){const refStrength=Math.max(.3,Math.min(1,Number(input.referenceStrength)||.65));parameters.reference_image_multiple=decoded.map(x=>x.b64);parameters.reference_information_extracted_multiple=decoded.map(()=>0.7);parameters.reference_strength_multiple=decoded.map(()=>refStrength)}
   response=await fetch(endpointFor(base,"ai/generate-image"),{method:"POST",headers:{"authorization":"Bearer "+key,"content-type":"application/json","accept":"application/json"},body:JSON.stringify({action:"generate",input:guidedPrompt.slice(0,14000),model,parameters})});
   if(!response.ok){const err=await response.json().catch(()=>({}));return json(400,{error:String(err?.message||err?.detail||("NovelAI 返回 HTTP "+response.status)).slice(0,450),provider,referenceMode:decoded.length>0})}
   data=await response.json().catch(()=>({}));
   const image=data?.images?.[0]?.image;
   if(!image)return json(502,{error:"NovelAI 已响应，但没有找到 images[0].image 图片数据。",provider});
   return resultImage(image,"image/png",{provider,referenceMode:decoded.length>0,usedReferences:decoded.map(x=>x.kind)});
  }
  if(decoded.length){
   const form=new FormData();form.append("model",model);form.append("prompt",guidedPrompt.slice(0,14000));form.append("size",size);form.append("n","1");
   decoded.forEach((img,index)=>form.append("image[]",new Blob([img.bytes],{type:img.mime}),"reference-"+img.kind+"-"+index+"."+(img.mime==="image/jpeg"?"jpg":img.mime.split("/")[1])));
   response=await fetch(endpointFor(base,"images/edits"),{method:"POST",headers:{"authorization":"Bearer "+key},body:form});
  }else{
   response=await fetch(endpointFor(base,"images/generations"),{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+key},body:JSON.stringify({model,prompt:guidedPrompt.slice(0,14000),size,n:1})});
  }
  data=await response.json().catch(()=>({}));
  if(!response.ok){const message=data?.error?.message||data?.message||("生图服务返回 HTTP "+response.status);return json(response.status>=400&&response.status<500?400:502,{error:String(message).slice(0,450),provider,referenceMode:decoded.length>0})}
  const first=data?.data?.[0]||data?.images?.[0]||{},imageUrl=typeof first.url==="string"?first.url:"",imageBase64=typeof first.b64_json==="string"?first.b64_json:(typeof first.base64==="string"?first.base64:"");
  if(!imageUrl&&!imageBase64)return json(502,{error:"服务已响应，但没有返回可识别的图片 URL 或 b64_json。请确认站点兼容 OpenAI Images API。",provider});
  return json(200,{image:imageUrl||("data:image/png;base64,"+imageBase64),revisedPrompt:String(first.revised_prompt||"").slice(0,1000),provider,referenceMode:decoded.length>0,usedReferences:decoded.map(x=>x.kind)});
 }catch(error){return json(502,{error:String(error?.message||"生图请求失败").slice(0,450)})}
};
